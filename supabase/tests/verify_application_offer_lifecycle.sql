-- Transactional fixture for the canonical application and offer commands.
BEGIN;

DO $test$
DECLARE
  request_id text;
  plan_version timestamp;
  v_org text := gen_random_uuid()::text;
  v_unit text := v_org || '-unit';
  v_listing text := v_org || '-listing';
  v_alternate text := v_org || '-alternate';
  v_person text := v_org || '-person';
  v_other_person text := v_org || '-other-person';
  v_auth uuid := gen_random_uuid();
  v_start timestamp := (CURRENT_DATE + 20)::timestamp;
  v_app text;
  v_other_app text;
  v_offer text;
  v_second_offer text;
  origin_id text;
  provider_id uuid := gen_random_uuid();
  v_contract text;
  v_replacement_contract text;
  v_move_in text;
  v_preserved_status public."ContractStatus";
  v_workflow_status public."ContractStatus";
  v_contract_version integer;
  v_expiry jsonb;
  v_checklist jsonb := '{"identityVerified":true,"inspectionCompleted":true,"keyReceiptCompleted":true,"tenantInformationAccepted":true}';
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

  INSERT INTO public."Organization" (id, name, "legalName") VALUES (v_org, 'Lifecycle', 'Lifecycle AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (v_org, 'Lifecycle', v_org, 'Lifecycle AB', true);
  INSERT INTO public."Property" (id, "organizationId", name, address, city)
  VALUES (v_org || '-property', v_org, 'Test', 'Testgatan 1', 'Teststad');
  INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, status,
    address, city, rent, deposit, "availableFrom")
  VALUES (v_unit, v_org, v_org || '-property', '1', 'OFFICE', 'PUBLISHED', 'Testgatan 1', 'Teststad', 5000, 1000, v_start);
  INSERT INTO public."Listing" (id, "organizationId", "unitId", title, slug, description, category, status, rent)
  VALUES (v_listing, v_org, v_unit, 'Testannons', v_listing, 'Testbeskrivning', 'COMMERCIAL', 'PUBLISHED', 5500),
         (v_alternate, v_org, v_unit, 'Annan annons', v_alternate, 'Testbeskrivning', 'COMMERCIAL', 'PUBLISHED', 5500);
  INSERT INTO auth.users (id, email) VALUES (v_auth, v_org || '@example.invalid');
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName")
  VALUES (v_person, v_org, 'Test', 'Sökande'), (v_other_person, v_org, 'Andra', 'Sökande');
  INSERT INTO public."User" (id, "authUserId", "organizationId", "personId", email, "isActive")
  VALUES (v_org || '-user', v_auth, v_org, v_person, v_org || '@example.invalid', true);

  v_app := public.submit_rental_application(v_listing, v_person,
    jsonb_build_object('desiredMoveInDate', CURRENT_DATE + 1), 'first', 'first')->>'applicationId';
  BEGIN
    PERFORM public.submit_rental_application(v_alternate, v_person, '{}', 'duplicate', 'duplicate');
    RAISE EXCEPTION 'same_person_unit_duplicate_accepted';
  EXCEPTION WHEN unique_violation THEN
    IF SQLERRM <> 'active_application_exists' THEN RAISE; END IF;
  END;
  v_other_app := public.submit_rental_application(v_alternate, v_other_person, '{}', 'second', 'second')->>'applicationId';

  UPDATE public."Application" SET status = 'UNDER_REVIEW' WHERE id IN (v_app, v_other_app);
  BEGIN
    PERFORM public.change_application_status(v_app, 'UNDER_REVIEW', 'NEEDS_SUPPLEMENT', ' ');
    RAISE EXCEPTION 'blank_supplement_request_accepted';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM <> 'supplement_request_required' THEN RAISE; END IF;
  END;
  PERFORM public.change_application_status(v_app, 'UNDER_REVIEW', 'NEEDS_SUPPLEMENT', 'Vilket datum passar?');
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claim.sub', v_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', v_auth)::text, true);
  IF public.current_person_application_detail(v_app)->>'supplementRequest' IS DISTINCT FROM 'Vilket datum passar?' THEN
    RAISE EXCEPTION 'supplement_request_missing_from_person_case';
  END IF;
  IF NOT public.current_person_has_active_application(v_alternate) THEN
    RAISE EXCEPTION 'same_person_unit_duplicate_not_detected_in_catalog';
  END IF;
  request_id := public.current_person_application_detail(v_app)->>'supplementRequestId';
  PERFORM public.submit_application_supplement(v_app, 'Den tjugonde passar.', request_id);
  PERFORM public.submit_application_supplement(v_app, 'Den tjugonde passar.', request_id);
  IF public.current_person_application_detail(v_app)->>'supplementRequest' IS NOT NULL THEN
    RAISE EXCEPTION 'K109: answered request looks open';
  END IF;
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM public.change_application_status(v_app, 'UNDER_REVIEW', 'NEEDS_SUPPLEMENT', 'Hur många?');
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  BEGIN
    PERFORM public.submit_application_supplement(v_app, 'Den tjugonde passar.', request_id);
    RAISE EXCEPTION 'K108: old answer accepted for a new question';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
  END;
  IF public.current_person_application_detail(v_app)->>'supplementRequest' IS DISTINCT FROM 'Hur många?' THEN
    RAISE EXCEPTION 'K108: missing second request';
  END IF;
  PERFORM public.submit_application_supplement(v_app, 'Två.', public.current_person_application_detail(v_app)->>'supplementRequestId');
  IF jsonb_array_length(public.current_person_application_detail(v_app)->'supplementHistory') IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'K109: expected two answered questions';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."ApplicationStatusEvent" WHERE "applicationId" = v_app
                 AND "toStatus" = 'UNDER_REVIEW' AND comment = 'Den tjugonde passar.') THEN
    RAISE EXCEPTION 'supplement_response_missing';
  END IF;
  BEGIN
    INSERT INTO public."ApplicationStatusEvent" ("applicationId","fromStatus","toStatus",comment,"createdAt") VALUES
      (v_app,'UNDER_REVIEW','NEEDS_SUPPLEMENT','Tidigare fråga',CURRENT_TIMESTAMP-interval '4 days'),
      (v_app,'NEEDS_SUPPLEMENT','UNDER_REVIEW','Tidigare svar',CURRENT_TIMESTAMP-interval '3 days');
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.current_person_application_detail(v_app)->'supplementHistory') h
      WHERE h->>'question'='Tidigare fråga' AND h->>'answer'='Tidigare svar') THEN
      RAISE EXCEPTION 'K109: unambiguous legacy question missing';
    END IF;
    RAISE EXCEPTION USING ERRCODE='P0011', MESSAGE='rollback legacy request';
  EXCEPTION WHEN SQLSTATE 'P0011' THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);

  v_offer := public.send_rental_offer(v_app, (CURRENT_TIMESTAMP + interval '1 day')::timestamp)->>'offerId';
  UPDATE public."Offer" SET "expiresAt" = CURRENT_TIMESTAMP - interval '1 minute' WHERE id = v_offer;
  v_offer := public.send_rental_offer(v_app, (CURRENT_TIMESTAMP + interval '1 day')::timestamp)->>'offerId';
  IF NOT EXISTS (SELECT 1 FROM public."Offer" WHERE "applicationId" = v_app AND status = 'EXPIRED') THEN
    RAISE EXCEPTION 'old_offer_not_expired';
  END IF;

  v_second_offer := public.send_rental_offer(v_other_app, (CURRENT_TIMESTAMP + interval '1 day')::timestamp)->>'offerId';
  -- K112: exercise both orders of the provider receipt and withdrawal. Each
  -- subtransaction rolls back before the real competing-acceptance case.
  FOR delivery_order IN 1..3 LOOP
    BEGIN
      SELECT j.id INTO origin_id FROM public."OutboxEvent" j
      JOIN public."Notification" n ON n.id=j."aggregateId" AND n."organizationId"=v_org
      WHERE j."organizationId"=v_org AND j."eventType"='portal.mail.notification'
        AND n."eventType"='offer_sent' AND n."personId"=v_other_person;
      IF origin_id IS NULL THEN RAISE EXCEPTION 'K112: original job missing'; END IF;
      UPDATE public."OutboxEvent" SET status='COMPLETED', "completedAt"=now(), payload=payload ||
        jsonb_build_object('providerId',provider_id,'deliveryOutcome','sent','providerStatus','accepted',
          'offerMailbox',repeat('1',64)) WHERE id=origin_id;
      IF delivery_order=1 THEN
        PERFORM public.record_portal_mail_event(provider_id,'delivered',now(),'first');
      END IF;
      UPDATE public."Offer" SET status='WITHDRAWN' WHERE id=v_second_offer;
      IF delivery_order<>1 AND EXISTS (SELECT FROM public."OutboxEvent" WHERE "organizationId"=v_org
          AND payload->>'kind'='offer_withdrawn') THEN RAISE EXCEPTION 'K112: unconfirmed withdrawal'; END IF;
      IF delivery_order=3 THEN
        PERFORM public.record_portal_mail_event(provider_id,'bounced',now(),'bounce');
      END IF;
      PERFORM public.record_portal_mail_event(provider_id,'delivered',now(),'first');
      PERFORM public.record_portal_mail_event(provider_id,'delivered',now(),'first');
      IF (SELECT count(*) FROM public."OutboxEvent" WHERE "organizationId"=v_org
          AND "eventType"='portal.mail.notification' AND payload->>'kind'='offer_withdrawn'
          AND payload->>'personId'=v_other_person AND payload->>'originalJobId'=origin_id
          AND NOT "webhookEligible") <> (CASE WHEN delivery_order=3 THEN 0 ELSE 1 END)
        THEN RAISE EXCEPTION 'K112: missing or duplicate withdrawal receipt'; END IF;
      RAISE EXCEPTION USING ERRCODE='P0011', MESSAGE='rollback provider simulation';
    EXCEPTION WHEN SQLSTATE 'P0011' THEN NULL;
    END;
  END LOOP;
  -- K39: a conflicting import must neither create a tenant nor invalidate the offer.
  IF public.apply_tenant_import_row(v_org,NULL,jsonb_build_object('unitNumber','1','firstName','Test','lastName','Import',
      'contractStartDate',CURRENT_DATE::text,'rent',5400))->>'status' IS DISTINCT FROM 'error'
    OR EXISTS (SELECT FROM public."Person" WHERE "organizationId"=v_org AND "lastName"='Import')
    OR NOT EXISTS (SELECT FROM public."Offer" WHERE id=v_offer AND status='SENT')
    THEN RAISE EXCEPTION 'K39 outstanding offer not preserved'; END IF;
  UPDATE public."Listing" SET rent = 9500 WHERE id = v_listing;
  UPDATE public."Unit" SET deposit = 2500 WHERE id = v_unit;
  BEGIN
    UPDATE public."Unit" SET status = 'BLOCKED' WHERE id = v_unit;
    PERFORM public.accept_rental_offer(v_offer, v_person);
    RAISE EXCEPTION 'blocked_unit_offer_accepted';
  EXCEPTION WHEN exclusion_violation THEN
    IF SQLERRM <> 'unit_not_available' THEN RAISE; END IF;
  END;
  v_contract := public.accept_rental_offer(v_offer, v_person)->>'contractId';
  IF NOT EXISTS (
    SELECT 1 FROM public."Contract" WHERE id = v_contract AND rent = 5500 AND deposit = 1000
      AND "startDate" = v_start AND type = 'COMMERCIAL'
  ) THEN RAISE EXCEPTION 'contract_does_not_use_frozen_offer_terms'; END IF;
  IF EXISTS (SELECT FROM public."OutboxEvent" WHERE "organizationId"=v_org AND payload->>'kind'='offer_withdrawn')
    OR NOT EXISTS (SELECT FROM public."OutboxEvent" WHERE "organizationId"=v_org AND id=origin_id
      AND status='COMPLETED' AND payload->>'deliveryOutcome'='skipped' AND "lastError"='offer_withdrawn_before_delivery')
    THEN RAISE EXCEPTION 'K112: competing accept left stale or extra mail'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public."Offer" WHERE id = v_second_offer AND status = 'WITHDRAWN') THEN
    RAISE EXCEPTION 'competing_unit_offer_not_withdrawn';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."Offer" WHERE id = v_second_offer
      AND "withdrawalReason" LIKE 'Ett annat erbjudande%')
     OR (SELECT count(*) FROM public."Notification" WHERE "organizationId" = v_org
       AND "personId" = v_other_person AND "eventType" = 'offer_withdrawn') <> 1
     OR EXISTS (SELECT 1 FROM public."Notification" WHERE "organizationId" = v_org
       AND "personId" = v_other_person AND "eventType" = 'application_closed') THEN
    RAISE EXCEPTION 'withdrawn offer notice did not explain the reason independently of final application status';
  END IF;
  BEGIN
    PERFORM public.accept_rental_offer(v_second_offer, v_other_person);
    RAISE EXCEPTION 'competing_unit_offer_accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'offer_not_open' THEN RAISE; END IF;
  END;

  UPDATE public."Reservation" SET "expiresAt" = CURRENT_TIMESTAMP - interval '1 minute' WHERE "contractId" = v_contract;
  PERFORM public.expire_unsigned_rental_reservation(v_org, v_unit);
  IF NOT EXISTS (SELECT 1 FROM public."Reservation" WHERE "contractId" = v_contract AND status = 'ACTIVE') THEN
    RAISE EXCEPTION 'live_signing_session_lost_reservation';
  END IF;

  UPDATE public."SigningSession" SET "expiresAt" = CURRENT_TIMESTAMP - interval '1 minute' WHERE "contractId" = v_contract;

  FOREACH v_preserved_status IN ARRAY ARRAY['PARTIALLY_SIGNED', 'SIGNED']::public."ContractStatus"[]
  LOOP
    UPDATE public."Contract" SET status = v_preserved_status WHERE id = v_contract;
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    SET LOCAL ROLE service_role;
    v_expiry := public.reconcile_unsigned_rental_reservations(5);
    RESET ROLE;
    IF v_preserved_status = 'PARTIALLY_SIGNED' AND (v_expiry->>'requiresReview')::integer < 1 THEN
      RAISE EXCEPTION 'partial signature missing from manual reconciliation count';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public."Contract" WHERE id = v_contract AND status = v_preserved_status)
       OR NOT EXISTS (SELECT 1 FROM public."Reservation" WHERE "contractId" = v_contract AND status = 'ACTIVE') THEN
      RAISE EXCEPTION 'signed_contract_or_reservation_changed_by_expiration';
    END IF;
  END LOOP;

  UPDATE public."Contract" SET status = 'SENT_FOR_SIGNING' WHERE id = v_contract;
  BEGIN
    INSERT INTO public."ContractSignature" (
      "organizationId", "signingSessionId", "contractId", "contractVersionId",
      "contractPartyId", "personId", "documentHash", "authenticationMethod"
    )
    SELECT v_org, s.id, s."contractId", s."contractVersionId",
      cp.id, cp."personId", 'test-proof', 'test'
    FROM public."SigningSession" s
    JOIN public."ContractParty" cp ON cp."contractId" = s."contractId"
    WHERE s."contractId" = v_contract AND cp."personId" = v_person;
    IF NOT FOUND THEN RAISE EXCEPTION 'signature_fixture_not_created'; END IF;

    PERFORM public.expire_unsigned_rental_reservation(v_org, v_unit);
    IF NOT EXISTS (SELECT 1 FROM public."Contract" WHERE id = v_contract AND status = 'SENT_FOR_SIGNING')
       OR NOT EXISTS (SELECT 1 FROM public."Reservation" WHERE "contractId" = v_contract AND status = 'ACTIVE') THEN
      RAISE EXCEPTION 'preserved_signature_evidence_ignored';
    END IF;

    -- Remove the simulated historical signature without exercising a DELETE path.
    RAISE EXCEPTION USING ERRCODE = 'P0011', MESSAGE = 'rollback_signature_fixture';
  EXCEPTION WHEN SQLSTATE 'P0011' THEN NULL;
  END;
  SET LOCAL ROLE service_role;
  v_expiry := public.reconcile_unsigned_rental_reservations(5);
  RESET ROLE;
  IF (v_expiry->>'expired')::integer < 1
     OR NOT EXISTS (SELECT 1 FROM public."Reservation" WHERE "contractId" = v_contract AND status = 'EXPIRED')
     OR NOT EXISTS (SELECT 1 FROM public."Contract" WHERE id = v_contract AND status = 'RESCINDED')
     OR NOT EXISTS (SELECT 1 FROM public."Unit" WHERE id = v_unit AND status = 'PUBLISHED') THEN
    RAISE EXCEPTION 'unsigned_reservation_did_not_release';
  END IF;
  v_second_offer := public.send_rental_offer(v_other_app, (CURRENT_TIMESTAMP + interval '1 day')::timestamp)->>'offerId';

  v_replacement_contract := public.accept_rental_offer(v_second_offer, v_other_person)->>'contractId';
  -- FAD-137: a later cleanup must not release the replacement reservation.
  PERFORM public.expire_unsigned_rental_reservation(v_org, v_unit);
  IF NOT EXISTS (SELECT 1 FROM public."Reservation" WHERE "contractId" = v_replacement_contract AND status = 'ACTIVE')
     OR NOT EXISTS (SELECT 1 FROM public."Reservation" WHERE "contractId" = v_contract AND status = 'EXPIRED')
     OR NOT EXISTS (SELECT 1 FROM public."Contract" WHERE id = v_contract AND status = 'RESCINDED') THEN
    RAISE EXCEPTION 'repeat_cleanup_changed_replacement_or_expired_reservation';
  END IF;
  UPDATE public."Contract" SET status = 'ACTIVE' WHERE id = v_replacement_contract;
  BEGIN
    PERFORM public.change_contract_status(v_replacement_contract, 'ACTIVE', 'RESCINDED', 'fixture');
    RAISE EXCEPTION 'active_contract_rescinded_without_workflow';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM <> 'invalid_contract_transition' THEN RAISE; END IF;
  END;
  IF NOT EXISTS (SELECT 1 FROM public."Contract" WHERE id = v_replacement_contract AND status = 'ACTIVE') THEN
    RAISE EXCEPTION 'active_contract_status_not_preserved';
  END IF;
  SELECT version INTO STRICT v_contract_version FROM public."Contract" WHERE id = v_replacement_contract;
  FOREACH v_workflow_status IN ARRAY ARRAY[
    'SENT_FOR_SIGNING', 'PARTIALLY_SIGNED', 'SIGNED', 'ACTIVE', 'TERMINATED', 'ENDED'
  ]::public."ContractStatus"[]
  LOOP
    BEGIN
      PERFORM public.change_contract_status(v_replacement_contract, 'ACTIVE', v_workflow_status, 'fixture');
      RAISE EXCEPTION 'dedicated_contract_workflow_bypassed';
    EXCEPTION WHEN object_not_in_prerequisite_state THEN
      IF SQLERRM <> 'dedicated_contract_command_required' THEN RAISE; END IF;
    END;
  END LOOP;
  IF NOT EXISTS (
    SELECT 1 FROM public."Contract" WHERE id = v_replacement_contract
      AND status = 'ACTIVE' AND version = v_contract_version
  ) THEN
    RAISE EXCEPTION 'rejected_contract_workflow_mutated_record';
  END IF;

  SELECT version INTO STRICT v_contract_version FROM public."Contract" WHERE id = v_contract;
  PERFORM public.change_contract_status(v_contract, 'RESCINDED', 'ARCHIVED', 'fixture');
  IF NOT EXISTS (
    SELECT 1 FROM public."Contract" WHERE id = v_contract
      AND status = 'ARCHIVED' AND version = v_contract_version + 1
  ) OR NOT EXISTS (
    SELECT 1 FROM public."ContractStatusEvent" WHERE "contractId" = v_contract
      AND "fromStatus" = 'RESCINDED' AND "toStatus" = 'ARCHIVED'
  ) THEN
    RAISE EXCEPTION 'contract_archive_missing_state_or_history';
  END IF;
  INSERT INTO public."MoveInCase" ("organizationId", "contractId", "unitId")
  VALUES (v_org, v_replacement_contract, v_unit) RETURNING id INTO v_move_in;
  BEGIN
    PERFORM public.complete_move_in(v_move_in, v_checklist, 1);
    RAISE EXCEPTION 'move_in_completed_before_start_without_decision';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM <> 'documented_early_move_in_required' THEN RAISE; END IF;
  END;
  INSERT INTO public."UserRole" ("userId", "roleId")
  SELECT v_org || '-user', id FROM public."Role" WHERE slug = 'superadmin' AND "organizationId" IS NULL;
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claim.sub', v_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', v_auth)::text, true);
  SELECT "updatedAt" INTO STRICT plan_version FROM public."MoveInCase" WHERE id=v_move_in;
  BEGIN
    UPDATE public."Contract" SET "endDate"=CURRENT_DATE+40 WHERE id=v_replacement_contract;
    PERFORM public.confirm_move_in_plan(v_move_in,plan_version, (CURRENT_DATE+41)::timestamp AT TIME ZONE 'Europe/Stockholm','Entré','Ring');
    RAISE EXCEPTION 'K93: appointment after contractual end';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM <> 'move_in_after_end' THEN RAISE; END IF;
  END;
  BEGIN
    UPDATE public."Contract" SET "startDate"=CURRENT_DATE-30,"endDate"=CURRENT_DATE-1 WHERE id=v_replacement_contract;
    PERFORM public.complete_move_in(v_move_in,v_checklist,1);
    RAISE EXCEPTION 'K94: completed after end';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM <> 'move_in_after_end' THEN RAISE; END IF;
  END;
  BEGIN
    UPDATE public."Contract" SET "endDate"=CURRENT_DATE+40 WHERE id=v_replacement_contract;
    PERFORM public.confirm_move_in_plan(v_move_in,plan_version,
      ((CURRENT_DATE+40)+time '23:59') AT TIME ZONE 'Europe/Stockholm','Entré','Ring');
    BEGIN
      UPDATE public."Contract" SET "endDate"=CURRENT_DATE+39 WHERE id=v_replacement_contract;
      RAISE EXCEPTION 'K93: shortened below booked day';
    EXCEPTION WHEN invalid_parameter_value THEN
      IF SQLERRM <> 'move_in_after_end' THEN RAISE; END IF;
    END;
    RAISE EXCEPTION USING ERRCODE='P0011', MESSAGE='rollback last-day appointment';
  EXCEPTION WHEN SQLSTATE 'P0011' THEN NULL;
  END;
  BEGIN
    UPDATE public."Contract" SET "startDate"=CURRENT_DATE-30,"endDate"=CURRENT_DATE-1 WHERE id=v_replacement_contract;
    BEGIN
      PERFORM public.complete_move_in(v_move_in,v_checklist || jsonb_build_object('actualMoveInDate',CURRENT_DATE-2),1);
      RAISE EXCEPTION 'K94: backdating without reason';
    EXCEPTION WHEN invalid_parameter_value THEN
      IF SQLERRM <> 'invalid_move_in_registration' THEN RAISE; END IF;
    END;
    PERFORM public.complete_move_in(v_move_in,v_checklist || jsonb_build_object('actualMoveInDate',CURRENT_DATE-2,
      'registrationReason','Registrerad efter helg'),1);
    IF NOT EXISTS (SELECT 1 FROM public."MoveInCase" WHERE id=v_move_in AND status='COMPLETED'
      AND (checklist->>'actualMoveInDate')::date=CURRENT_DATE-2 AND "completedAt"::date=CURRENT_DATE) THEN
      RAISE EXCEPTION 'K94: event date and recording timestamp not distinct';
    END IF;
    RAISE EXCEPTION USING ERRCODE='P0011', MESSAGE='rollback late registration';
  EXCEPTION WHEN SQLSTATE 'P0011' THEN NULL;
  END;
  SET LOCAL ROLE authenticated;
  PERFORM public.run_admin_move_workflow('move_in', v_move_in, 1, v_checklist || '{"earlyMoveInReason":"Godkänt nyckelöverlämnande"}');
  PERFORM public.run_admin_move_workflow('move_in', v_move_in, 0, '{"replayed":true}');
  RESET ROLE;
  IF NOT EXISTS (
    SELECT 1 FROM public."MoveInCase" WHERE id = v_move_in
      AND checklist - 'earlyMoveIn' = v_checklist
      AND checklist->'earlyMoveIn'->>'reason' = 'Godkänt nyckelöverlämnande'
      AND checklist->'earlyMoveIn'->>'decidedByUserId' = v_org || '-user'
  ) OR (SELECT COUNT(*) FROM public."AuditEvent" WHERE "organizationId" = v_org
      AND "entityId" = v_move_in AND action = 'move_in_completed') <> 1 THEN
    RAISE EXCEPTION 'early_move_in_decision_or_idempotency_missing';
  END IF;
END
$test$;

ROLLBACK;
