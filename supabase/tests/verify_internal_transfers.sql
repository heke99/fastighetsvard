-- FAD-196/237: disposable, rolled-back domain + authorization acceptance.
BEGIN;

DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  other_org text := gen_random_uuid()::text;
  staff_auth uuid := gen_random_uuid();
  foreign_auth uuid := gen_random_uuid();
  tenant_auth uuid;
  chosen_auth uuid;
  staff_id text := org || '-staff';
  role_id text := org || '-role';
  tenant_role text;
  person_id text;
  old_id text;
  new_id text;
  chosen_old text;
  chosen_new text;
  chosen_person text;
  chosen_case text;
  chosen_offer text;
  chosen_old_version integer;
  application_id text;
  offer_id text;
  case_id text;
  fixture record;
  payload jsonb;
  receipt jsonb;
  replay jsonb;
  planned jsonb;
  accepted jsonb;
  confirmed jsonb;
  source jsonb;
  challenge jsonb;
  items jsonb;
  audit_count bigint;
  end_date timestamp := (date_trunc('month',CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm') + interval '4 months' - interval '1 day')::timestamp;
  new_start timestamp := (date_trunc('month',CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm') + interval '4 months')::timestamp;
  today date := (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date;
  final_key text;
  draft_key text;
BEGIN
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  INSERT INTO public."Organization" (id,name,"legalName") VALUES (org,'Transfer fixture','Transfer fixture AB'),(other_org,'Other fixture','Other fixture AB');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary")
    VALUES (org,'Transfer',org,'Transfer fixture AB',true),
      (other_org,'Other',other_org,'Other fixture AB',true);
  INSERT INTO public."Property" (id,"organizationId",name,address,city,"publiclyListed")
    VALUES (org || '-property',org,'Fixture','Testgatan 1','Teststad',true),
      (other_org || '-property',other_org,'Other','Testgatan 2','Teststad',false);
  INSERT INTO auth.users (id,email) VALUES (staff_auth,org || '-staff@example.invalid'),(foreign_auth,other_org || '@example.invalid');
  INSERT INTO public."User" (id,"authUserId","organizationId",email,"isActive")
    VALUES (staff_id,staff_auth,org,org || '-staff@example.invalid',true),
      (other_org || '-staff',foreign_auth,other_org,other_org || '@example.invalid',true);
  INSERT INTO public."Role" (id,"organizationId",name,slug)
    VALUES (role_id,org,'Transfer handler','transfer-handler'),(other_org || '-role',other_org,'Other handler','other-handler');
  INSERT INTO public."RolePermission" ("roleId",permission)
    SELECT r,p FROM unnest(ARRAY[role_id,other_org || '-role']) r CROSS JOIN unnest(ARRAY['contracts:read','contracts:update','contracts:approve']) p;
  INSERT INTO public."UserRole" ("userId","roleId") VALUES (staff_id,role_id),(other_org || '-staff',other_org || '-role');

  FOR fixture IN SELECT * FROM (VALUES
    ('current-no','ACTIVE',-30,NULL::integer,false,false),
    ('current-yes','ACTIVE',-30,NULL::integer,true,true),
    ('current-missing','ACTIVE',-30,NULL::integer,NULL::boolean,true),
    ('future-missing','ACTIVE',30,NULL::integer,NULL::boolean,false),
    ('ended-period','ACTIVE',-60,-1,NULL::boolean,false),
    ('ended-status','ENDED',-60,-1,NULL::boolean,false),
    ('confirmed-ended','ACTIVE',-60,NULL::integer,NULL::boolean,false),
    ('inclusive-today','ACTIVE',-60,0,NULL::boolean,true)
  ) AS scenarios(label,status,start_days,end_days,explicit_flag,expected_flag)
  LOOP
    tenant_auth := gen_random_uuid();
    person_id := org || '-' || fixture.label || '-person';
    old_id := org || '-' || fixture.label || '-old';
    INSERT INTO auth.users (id,email) VALUES (tenant_auth,person_id || '@example.invalid');
    INSERT INTO public."Person" (id,"organizationId","firstName","lastName") VALUES (person_id,org,'Transfer','Fixture');
    INSERT INTO public."User" (id,"authUserId","organizationId","personId",email,"emailVerifiedAt","isActive")
      VALUES (person_id || '-user',tenant_auth,org,person_id,person_id || '@example.invalid',CURRENT_TIMESTAMP,true);
    INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,status,address,city,rent)
      VALUES (old_id || '-unit',org,org || '-property',fixture.label || '-old','APARTMENT','RENTED','Gamla gatan 1','Teststad',5000),
        (person_id || '-unit',org,org || '-property',fixture.label || '-new','APARTMENT','PUBLISHED','Nya gatan 1','Teststad',6000);
    INSERT INTO public."Contract" (id,"organizationId","unitId","contractNumber",status,"startDate","endDate",rent)
      VALUES (old_id,org,old_id || '-unit',fixture.label,fixture.status::public."ContractStatus",today + fixture.start_days,
        CASE WHEN fixture.end_days IS NULL THEN NULL ELSE today + fixture.end_days END,5000);
    INSERT INTO public."ContractParty" ("contractId","personId",role) VALUES (old_id,person_id,'TENANT');
    IF fixture.label = 'confirmed-ended' THEN
      INSERT INTO public."Termination" ("organizationId","contractId","requestedByPersonId","desiredMoveOutDate","earliestEndDate","effectiveEndDate",status)
        VALUES (org,old_id,person_id,today - 1,today - 1,today - 1,'COMPLETED');
    END IF;
    INSERT INTO public."Listing" (id,"organizationId","unitId",title,slug,description,category,status,rent,"moveInDate")
      VALUES (person_id || '-listing',org,person_id || '-unit','Fixture',person_id || '-listing','Fixture','RENTAL','PUBLISHED',6000,new_start);
    payload := jsonb_build_object('employment','Anställd','monthlyIncome',25000,'consentVersion','privacy-notice-ack-v1','consentTextHash',repeat('a',64));
    IF fixture.explicit_flag IS NOT NULL THEN payload := payload || jsonb_build_object('isInternalTransfer',fixture.explicit_flag); END IF;
    PERFORM set_config('request.jwt.claim.role','authenticated',true);
    PERFORM set_config('request.jwt.claim.sub',tenant_auth::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',tenant_auth)::text,true);
    receipt := public.submit_rental_application(person_id || '-listing',person_id,payload,'submit-' || fixture.label,'hash-' || fixture.label);
    application_id := receipt->>'applicationId';
    IF (receipt->>'isInternalTransfer')::boolean IS DISTINCT FROM fixture.expected_flag
      OR (SELECT "isInternalTransfer" FROM public."Application" WHERE id = application_id) IS DISTINCT FROM fixture.expected_flag
      OR (SELECT (snapshot->>'isInternalTransfer')::boolean FROM public."ApplicationSnapshot" WHERE "applicationId" = application_id) IS DISTINCT FROM fixture.expected_flag
      OR (SELECT (snapshot->'submittedPayload'->>'isInternalTransfer')::boolean FROM public."ApplicationSnapshot" WHERE "applicationId" = application_id) IS DISTINCT FROM fixture.expected_flag
      OR (SELECT ("after"->>'internalTransfer')::boolean FROM public."AuditEvent" WHERE "entityId" = application_id AND action = 'application_submitted') IS DISTINCT FROM fixture.expected_flag
    THEN RAISE EXCEPTION 'transfer_flag_disagrees: %',fixture.label; END IF;
    replay := public.submit_rental_application(person_id || '-listing',person_id,payload,'submit-' || fixture.label,'hash-' || fixture.label);
    IF replay IS DISTINCT FROM receipt OR (SELECT count(*) FROM public."AuditEvent" WHERE "entityId" = application_id AND action = 'application_submitted') <> 1 THEN
      RAISE EXCEPTION 'application_transfer_replay_changed_evidence';
    END IF;
    PERFORM set_config('request.jwt.claim.role','service_role',true);
    UPDATE public."Application" SET status = 'UNDER_REVIEW' WHERE id = application_id;
    offer_id := public.send_rental_offer(application_id,(CURRENT_TIMESTAMP + interval '1 day')::timestamp)->>'offerId';
    accepted := public.accept_rental_offer(offer_id,person_id,NULL,'accept-' || fixture.label,'accept-hash-' || fixture.label);
    new_id := accepted->>'contractId';
    IF (SELECT "isInternalTransfer" FROM public."Offer" WHERE id = offer_id) IS DISTINCT FROM fixture.expected_flag
      OR (accepted->>'internalTransferPending')::boolean IS DISTINCT FROM fixture.expected_flag
      OR (SELECT count(*) FROM public."InternalTransferCase" WHERE "newContractId" = new_id) <> (CASE WHEN fixture.expected_flag THEN 1 ELSE 0 END)
      OR EXISTS (SELECT 1 FROM public."Termination" WHERE "contractId" = old_id AND status <> 'COMPLETED')
      OR EXISTS (SELECT 1 FROM public."Contract" WHERE id = new_id AND "replacesContractId" IS NOT NULL)
    THEN RAISE EXCEPTION 'transfer_choice_did_not_reach_offer_safely: %',fixture.label; END IF;
    IF fixture.label = 'current-yes' THEN
      chosen_old := old_id; chosen_new := new_id; chosen_person := person_id; chosen_auth := tenant_auth; chosen_offer := offer_id;
      SELECT id INTO STRICT chosen_case FROM public."InternalTransferCase" WHERE "newContractId" = new_id;
      IF NOT EXISTS (SELECT 1 FROM public."AuditEvent" WHERE "entityId" = chosen_case
        AND action = 'internal_transfer_opened' AND "actorType" = 'person' AND "actorId" = chosen_person
        AND "after"->>'source' = 'offer_acceptance') THEN
        RAISE EXCEPTION 'accepted_offer_audit_lost_person_source';
      END IF;
    END IF;
  END LOOP;

  -- Invalid explicit values, including JSON null, must not become a fallback.
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claim.sub',chosen_auth::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',chosen_auth)::text,true);
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,status,address,city,rent)
    VALUES (org || '-invalid-unit',org,org || '-property','invalid','APARTMENT','PUBLISHED','Testgatan 5','Teststad',5000);
  INSERT INTO public."Listing" (id,"organizationId","unitId",title,slug,description,category,status,rent)
    VALUES (org || '-invalid-listing',org,org || '-invalid-unit','Invalid flag',org || '-invalid-listing','Fixture','RENTAL','PUBLISHED',5000);
  FOR payload IN SELECT value FROM jsonb_array_elements('["false",null,0,{},[]]'::jsonb) LOOP
    BEGIN
      PERFORM public.submit_rental_application(org || '-invalid-listing',chosen_person,
        jsonb_build_object('employment','Anställd','monthlyIncome',25000,'consentVersion','privacy-notice-ack-v1',
          'consentTextHash',repeat('a',64),'isInternalTransfer',payload),'invalid-flag','invalid-flag');
      RAISE EXCEPTION 'malformed_transfer_flag_accepted';
    EXCEPTION WHEN invalid_parameter_value THEN
      IF SQLERRM <> 'application_transfer_flag_invalid' THEN RAISE; END IF;
    END;
  END LOOP;
  IF EXISTS (SELECT 1 FROM public."Application" WHERE "listingId" = org || '-invalid-listing') THEN
    RAISE EXCEPTION 'rejected_transfer_flag_left_application';
  END IF;
  BEGIN
    PERFORM public.run_admin_internal_transfer(chosen_case,'claim',1,NULL,NULL,NULL,'tenant-claim');
    RAISE EXCEPTION 'tenant_could_claim_transfer';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.current_admin_internal_transfers();
    RAISE EXCEPTION 'tenant_could_read_transfers';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.request_contract_termination(chosen_old,chosen_person,end_date,'Bypass',true,chosen_new,'bypass','bypass');
    RAISE EXCEPTION 'direct_transfer_notice_bypassed_case';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    IF SQLERRM <> 'internal_transfer_coordination_required' THEN RAISE; END IF;
  END;
  IF has_table_privilege('authenticated','public."InternalTransferCase"','INSERT,UPDATE,DELETE,SELECT')
    OR has_table_privilege('anon','public."InternalTransferCase"','SELECT') THEN
    RAISE EXCEPTION 'raw_transfer_table_exposed';
  END IF;

  PERFORM set_config('request.jwt.claim.sub',foreign_auth::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',foreign_auth)::text,true);
  IF public.current_admin_internal_transfers()->>'total' IS DISTINCT FROM '0' THEN RAISE EXCEPTION 'other_org_transfers_visible'; END IF;
  BEGIN
    PERFORM public.run_admin_internal_transfer(chosen_case,'claim',1,NULL,NULL,NULL,'foreign-claim');
    RAISE EXCEPTION 'other_org_transfer_claimed';
  EXCEPTION WHEN no_data_found THEN NULL; END;

  PERFORM set_config('request.jwt.claim.sub',staff_auth::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff_auth)::text,true);
  -- A role permission must not revive disabled, supplier or portal-only staff.
  BEGIN
    UPDATE public."User" SET "staffDeactivatedAt" = CURRENT_TIMESTAMP WHERE id = staff_id;
    PERFORM public.run_admin_internal_transfer(chosen_case,'claim',1,NULL,NULL,NULL,'disabled-claim');
    RAISE EXCEPTION 'disabled_staff_claimed_transfer';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public."Supplier" (id,"organizationId",name) VALUES (org || '-supplier',org,'Fixture supplier');
    UPDATE public."User" SET "supplierId" = org || '-supplier' WHERE id = staff_id;
    PERFORM public.current_admin_internal_transfers();
    RAISE EXCEPTION 'supplier_read_transfer_workspace';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    SELECT id INTO STRICT tenant_role FROM public."Role" WHERE slug = 'contractor' AND "organizationId" IS NULL;
    DELETE FROM public."UserRole" WHERE "userId" = staff_id;
    INSERT INTO public."UserRole" ("userId","roleId") VALUES (staff_id,tenant_role);
    INSERT INTO public."RolePermission" ("roleId",permission) VALUES (tenant_role,'contracts:read'),(tenant_role,'contracts:update') ON CONFLICT DO NOTHING;
    PERFORM public.run_admin_internal_transfer(chosen_case,'claim',1,NULL,NULL,NULL,'portal-role-claim');
    RAISE EXCEPTION 'portal_role_claimed_transfer_with_granted_permission';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  SELECT version INTO chosen_old_version FROM public."Contract" WHERE id = chosen_old;
  IF NOT EXISTS (SELECT 1 FROM public."InternalTransferCase" WHERE id = chosen_case AND status = 'PENDING'
    AND "oldContractId" IS NULL AND "approvedEndDate" IS NULL AND "responsibleUserId" IS NULL) THEN
    RAISE EXCEPTION 'pending_case_guessed_old_lease_or_handler';
  END IF;
  receipt := public.run_admin_internal_transfer(chosen_case,'claim',1,NULL,NULL,NULL,'staff-claim');
  IF receipt IS DISTINCT FROM public.run_admin_internal_transfer(chosen_case,'claim',1,NULL,NULL,NULL,'staff-claim')
    OR receipt->>'responsibleUserId' IS DISTINCT FROM staff_id THEN RAISE EXCEPTION 'claim_not_idempotent'; END IF;
  BEGIN
    PERFORM public.run_admin_internal_transfer(chosen_case,'claim',1,NULL,NULL,NULL,'stale-claim');
    RAISE EXCEPTION 'stale_transfer_version_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    IF SQLERRM <> 'optimistic_lock_conflict' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.run_admin_internal_transfer(chosen_case,'plan',2,org || '-current-no-old',end_date,NULL,'wrong-person');
    RAISE EXCEPTION 'different_person_old_contract_selected';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'person_not_party_to_both_contracts' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.run_admin_internal_transfer(chosen_case,'plan',2,chosen_old,today::timestamp,NULL,'early-date');
    RAISE EXCEPTION 'notice_period_bypassed';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM <> 'transfer_end_date_invalid' THEN RAISE; END IF;
  END;
  BEGIN
    INSERT INTO public."Termination" ("organizationId","contractId","requestedByPersonId","desiredMoveOutDate","earliestEndDate","effectiveEndDate",status)
      VALUES (org,chosen_old,chosen_person,today - 1,today - 1,today - 1,'COMPLETED');
    SELECT value INTO items FROM jsonb_array_elements(public.current_admin_internal_transfers()->'items')
      WHERE value->>'id' = chosen_case;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(items->'oldContractOptions') WHERE value->>'id' = chosen_old) THEN
      RAISE EXCEPTION 'completed_period_still_selectable';
    END IF;
    PERFORM public.run_admin_internal_transfer(chosen_case,'plan',2,chosen_old,end_date,NULL,'completed-old');
    RAISE EXCEPTION 'completed_period_old_lease_planned';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM <> 'transfer_contract_period_invalid' THEN RAISE; END IF;
  END;
  BEGIN
    INSERT INTO public."Termination" ("organizationId","contractId","requestedByPersonId","desiredMoveOutDate","earliestEndDate","effectiveEndDate",status)
      VALUES (org,chosen_new,chosen_person,today - 1,today - 1,today - 1,'COMPLETED');
    PERFORM public.run_admin_internal_transfer(chosen_case,'plan',2,chosen_old,end_date,NULL,'completed-new');
    RAISE EXCEPTION 'completed_period_new_lease_planned';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM <> 'transfer_contract_period_invalid' THEN RAISE; END IF;
  END;
  planned := public.run_admin_internal_transfer(chosen_case,'plan',2,chosen_old,end_date,NULL,'staff-plan');
  IF planned IS DISTINCT FROM public.run_admin_internal_transfer(chosen_case,'plan',2,chosen_old,end_date,NULL,'staff-plan')
    OR (SELECT version FROM public."Contract" WHERE id = chosen_old) <> chosen_old_version
    OR EXISTS (SELECT 1 FROM public."Termination" WHERE "contractId" = chosen_old)
    OR EXISTS (SELECT 1 FROM public."MoveOutCase" WHERE "contractId" = chosen_old) THEN
    RAISE EXCEPTION 'planning_mutated_old_lease';
  END IF;
  BEGIN
    PERFORM public.run_admin_internal_transfer(chosen_case,'confirm',3,chosen_old,end_date,NULL,'unsigned-confirm');
    RAISE EXCEPTION 'unsigned_new_lease_allowed_coordination';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    IF SQLERRM <> 'new_contract_not_active' THEN RAISE; END IF;
  END;

  -- Exercise the real version/signature/package/finalization/activation chain.
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  draft_key := org || '/' || chosen_new || '/' || gen_random_uuid()::text || '.pdf';
  source := public.publish_contract_signing_source(org,chosen_new,staff_id,
    jsonb_build_array(jsonb_build_object('name','avtal.pdf','sha256',repeat('b',64),'key',draft_key)));
  challenge := public.create_signing_challenge(chosen_new,chosen_person,'code-hash','destination-hash',LOCALTIMESTAMP + interval '5 minutes');
  PERFORM public.confirm_signing_challenge_delivery(challenge->>'challengeId');
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claim.sub',chosen_auth::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',chosen_auth)::text,true);
  PERFORM public.verify_contract_source_signing_challenge(challenge->>'challengeId',chosen_new,source->>'documentHash','code-hash');
  IF EXISTS (SELECT 1 FROM public."Termination" WHERE "contractId" = chosen_old)
    OR (SELECT status FROM public."Contract" WHERE id = chosen_old) <> 'ACTIVE' THEN
    RAISE EXCEPTION 'new_signature_terminated_old_contract';
  END IF;
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  final_key := org || '/' || chosen_new || '/' || (source->>'versionId') || '.pdf';
  INSERT INTO storage.objects (id,bucket_id,name,metadata) VALUES
    (gen_random_uuid(),'contract-drafts',draft_key,'{"size":500}'),(gen_random_uuid(),'signed-contracts',final_key,'{"size":500}');
  PERFORM public.prepare_contract_signing_package(org,chosen_new,source->>'versionId',source->>'documentHash',
    jsonb_build_array(jsonb_build_object('name','avtal.pdf','key',final_key,'sha256',repeat('b',64),'sizeBytes',500)));
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claim.sub',staff_auth::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff_auth)::text,true);
  PERFORM public.finalize_contract_signing_source(chosen_new,source->>'versionId');
  PERFORM public.activate_signed_contract(chosen_new,'transfer-activate','transfer-activate');
  IF EXISTS (SELECT 1 FROM public."Termination" WHERE "contractId" = chosen_old)
    OR (SELECT version FROM public."Contract" WHERE id = chosen_old) <> chosen_old_version
    OR (SELECT status FROM public."InternalTransferCase" WHERE id = chosen_case) <> 'PENDING' THEN
    RAISE EXCEPTION 'new_activation_changed_old_lease_or_confirmed_transfer';
  END IF;
  BEGIN
    PERFORM public.run_admin_internal_transfer(chosen_case,'confirm',3,chosen_old,end_date + interval '1 day',NULL,'changed-plan');
    RAISE EXCEPTION 'confirmation_changed_saved_plan';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    IF SQLERRM <> 'transfer_plan_changed' THEN RAISE; END IF;
  END;
  UPDATE public."Unit" SET status = 'BLOCKED' WHERE id = chosen_old || '-unit';
  confirmed := public.run_admin_internal_transfer(chosen_case,'confirm',3,chosen_old,end_date,NULL,'staff-confirm');
  IF confirmed->>'status' IS DISTINCT FROM 'CONFIRMED'
    OR confirmed->>'responsibleUserId' IS DISTINCT FROM staff_id
    OR NOT EXISTS (SELECT 1 FROM public."Termination" WHERE id = confirmed->>'terminationId' AND "contractId" = chosen_old
      AND "newContractId" = chosen_new AND "isInternalTransfer" AND status = 'CONFIRMED' AND "effectiveEndDate" = end_date)
    OR NOT EXISTS (SELECT 1 FROM public."Contract" WHERE id = chosen_old AND status = 'ACTIVE' AND "endDate" IS NULL AND "terminationEffectiveDate" = end_date)
    OR NOT EXISTS (SELECT 1 FROM public."Contract" WHERE id = chosen_new AND status = 'ACTIVE' AND "replacesContractId" = chosen_old)
    OR (SELECT count(*) FROM public."MoveOutCase" WHERE "contractId" = chosen_old) <> 1
    OR (SELECT status FROM public."Unit" WHERE id = chosen_old || '-unit') <> 'BLOCKED' THEN
    RAISE EXCEPTION 'confirmed_transfer_incomplete_or_ended_old_lease';
  END IF;
  SELECT count(*) INTO audit_count FROM public."AuditEvent" WHERE "entityId" IN (chosen_case,confirmed->>'terminationId');
  IF confirmed IS DISTINCT FROM public.run_admin_internal_transfer(chosen_case,'confirm',3,chosen_old,end_date,NULL,'staff-confirm')
    OR confirmed IS DISTINCT FROM public.run_admin_internal_transfer(chosen_case,'confirm',3,chosen_old,end_date,NULL,'staff-confirm-again')
    OR audit_count <> (SELECT count(*) FROM public."AuditEvent" WHERE "entityId" IN (chosen_case,confirmed->>'terminationId'))
    OR (SELECT count(*) FROM public."AuditEvent" WHERE "entityId" = chosen_case AND action = 'internal_transfer_confirmed') <> 1
    OR NOT EXISTS (SELECT 1 FROM public."AuditEvent" WHERE "entityId" = chosen_case AND action = 'internal_transfer_confirmed'
      AND "actorId" = staff_id AND "after"->>'oldContractId' = chosen_old AND "after"->>'newContractId' = chosen_new
      AND "after"->>'terminationId' = confirmed->>'terminationId') THEN
    RAISE EXCEPTION 'transfer_replay_duplicated_or_lost_audit';
  END IF;
  BEGIN
    PERFORM public.complete_move_out((SELECT id FROM public."MoveOutCase" WHERE "contractId" = chosen_old),
      '{"inspectionCompleted":true,"keysReturned":true,"meterReadingRecorded":true,"settlementReviewed":true}');
    RAISE EXCEPTION 'transfer_ended_old_lease_early';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'contract_end_date_not_reached' THEN RAISE; END IF;
  END;

  -- Upgrade recovery uses the same queue function for an already accepted offer.
  -- No guessing of the old lease, termination, or duplicate audit is permitted.
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  INSERT INTO public."Contract" (id,"organizationId","unitId","contractNumber",status,"startDate",rent)
    VALUES (org || '-legacy-contract',org,org || '-invalid-unit','LEGACY','SENT_FOR_SIGNING',new_start,5000);
  INSERT INTO public."ContractParty" ("contractId","personId",role) VALUES (org || '-legacy-contract',chosen_person,'TENANT');
  INSERT INTO public."Application" (id,"organizationId","listingId","mainApplicantPersonId",status,"isInternalTransfer")
    VALUES (org || '-legacy-application',org,org || '-invalid-listing',chosen_person,'CONTRACT_SENT',true);
  INSERT INTO public."ApplicationMember" ("applicationId","personId",role) VALUES (org || '-legacy-application',chosen_person,'MAIN_APPLICANT');
  ALTER TABLE public."Offer" DISABLE TRIGGER "Offer_queue_internal_transfer";
  INSERT INTO public."Offer" (id,"organizationId","listingId","applicationId","personId",status,"expiresAt","isInternalTransfer","contractId")
    VALUES (org || '-legacy-offer',org,org || '-invalid-listing',org || '-legacy-application',chosen_person,'ACCEPTED',LOCALTIMESTAMP + interval '1 day',true,org || '-legacy-contract');
  ALTER TABLE public."Offer" ENABLE TRIGGER "Offer_queue_internal_transfer";
  IF EXISTS (SELECT 1 FROM public."InternalTransferCase" WHERE "offerId" = org || '-legacy-offer') THEN
    RAISE EXCEPTION 'upgrade_fixture_already_had_case';
  END IF;
  case_id := public.queue_internal_transfer(org || '-legacy-offer');
  IF case_id IS NULL OR case_id IS DISTINCT FROM public.queue_internal_transfer(org || '-legacy-offer')
    OR NOT EXISTS (SELECT 1 FROM public."InternalTransferCase" WHERE id = case_id AND status = 'PENDING'
      AND "oldContractId" IS NULL AND "approvedEndDate" IS NULL AND "responsibleUserId" IS NULL)
    OR (SELECT count(*) FROM public."AuditEvent" WHERE "entityId" = case_id AND action = 'internal_transfer_opened') <> 1
    OR NOT EXISTS (SELECT 1 FROM public."AuditEvent" WHERE "entityId" = case_id AND action = 'internal_transfer_opened'
      AND "actorType" = 'system' AND "actorId" = 'internal_transfer_recovery'
      AND "after"->>'source' = 'accepted_offer_recovery')
    OR (SELECT count(*) FROM public."Termination" WHERE "contractId" = chosen_old) <> 1 THEN
    RAISE EXCEPTION 'upgrade_recovery_duplicated_or_changed_lease';
  END IF;
  BEGIN
    PERFORM public.complete_internal_transfer(chosen_old,chosen_new,chosen_person,end_date);
    RAISE EXCEPTION 'legacy_rpc_bypassed_transfer_case';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    IF SQLERRM <> 'internal_transfer_coordination_required' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM public.run_admin_internal_transfer(case_id,'claim',1,NULL,NULL,NULL,'upgrade-claim');
  BEGIN
    PERFORM public.run_admin_internal_transfer(case_id,'plan',2,chosen_old,end_date,NULL,'competing-old-lease');
    RAISE EXCEPTION 'competing_transfer_reused_old_contract';
  EXCEPTION WHEN unique_violation THEN
    IF SQLERRM <> 'termination_already_open' THEN RAISE; END IF;
  END;
  receipt := public.run_admin_internal_transfer(case_id,'cancel',2,NULL,NULL,'Hyresgästen avstår','upgrade-cancel');
  IF receipt IS DISTINCT FROM public.run_admin_internal_transfer(case_id,'cancel',2,NULL,NULL,'Hyresgästen avstår','upgrade-cancel')
    OR (SELECT status FROM public."Contract" WHERE id = org || '-legacy-contract') <> 'SENT_FOR_SIGNING'
    OR (SELECT status FROM public."Contract" WHERE id = chosen_old) <> 'ACTIVE'
    OR EXISTS (SELECT 1 FROM public."InternalTransferCase" WHERE "organizationId" = org AND status = 'COORDINATING') THEN
    RAISE EXCEPTION 'cancel_pending_transfer_changed_contract_or_left_transient_state';
  END IF;

  -- The ordinary tenant command keeps its existing request/review semantics.
  SELECT "authUserId" INTO tenant_auth FROM public."User" WHERE "personId" = org || '-current-no-person';
  PERFORM set_config('request.jwt.claim.sub',tenant_auth::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',tenant_auth)::text,true);
  receipt := public.request_contract_termination(org || '-current-no-old',org || '-current-no-person',end_date,
    'Ordinarie uppsägning',false,NULL,'ordinary-notice','ordinary-notice');
  IF receipt->>'status' IS DISTINCT FROM 'REQUESTED'
    OR receipt IS DISTINCT FROM public.request_contract_termination(org || '-current-no-old',org || '-current-no-person',end_date,
      'Ordinarie uppsägning',false,NULL,'ordinary-notice','ordinary-notice')
    OR (SELECT status FROM public."Contract" WHERE id = org || '-current-no-old') <> 'ACTIVE'
    OR (SELECT "isInternalTransfer" FROM public."Termination" WHERE id = receipt->>'terminationId') THEN
    RAISE EXCEPTION 'ordinary_notice_semantics_changed';
  END IF;
END
$test$;

ROLLBACK;
