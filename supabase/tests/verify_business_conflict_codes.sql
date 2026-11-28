-- Business conflicts return HTTP409 without requesting transaction retries.
BEGIN;

DO $catalog$
DECLARE target record; body text; expected_statement text; actual_count integer;
BEGIN
  FOR target IN SELECT * FROM (VALUES
    ('public.change_application_status(text,"ApplicationStatus","ApplicationStatus",text)', 'optimistic_lock_conflict', 1, ' = '),
    ('public.change_contract_status(text,"ContractStatus","ContractStatus",text)', 'optimistic_lock_conflict', 1, ' = '),
    ('public.change_listing_status(text,"ListingStatus","ListingStatus")', 'optimistic_lock_conflict', 1, ' = '),
    ('public.claim_invitation(text,uuid)', 'invitation_claim_race_lost', 1, ' = '),
    ('public.complete_move_in(text,jsonb,integer)', 'optimistic_lock_conflict', 1, ' = '),
    ('public.confirm_contract_termination(text,integer,text)', 'optimistic_lock_conflict', 1, ' = '),
    ('public.create_contract_version(text,jsonb,text,integer)', 'optimistic_lock_conflict', 1, ' = '),
    ('public.edit_listing_record(text,text,text,text,jsonb)', 'optimistic_lock_conflict', 3, '='),
    ('public.edit_listing_record_versioned(text,text,text,text,jsonb)', 'property_photo_stage_expired', 1, ' = '),
    ('public.reorder_listing_media(text,text,text,text[],text[])', 'optimistic_lock_conflict', 1, ' = '),
    ('public.run_admin_move_workflow(text,text,integer,jsonb)', 'optimistic_lock_conflict', 1, ' = '),
    ('public.send_rental_offer(text,timestamp without time zone,integer)', 'optimistic_lock_conflict', 1, ' = '),
    ('public.submit_rental_application(text,text,jsonb,text,text)', 'optimistic_lock_conflict', 1, ' = ')
  ) AS known(signature,message,occurrences,assignment)
  LOOP
    body := pg_get_functiondef(to_regprocedure(target.signature));
    expected_statement := format('RAISE EXCEPTION %L USING ERRCODE%s%L;', target.message,target.assignment,'PT409');
    actual_count := (length(body)-length(replace(body,expected_statement,'')))/length(expected_statement);
    IF body IS NULL OR actual_count <> target.occurrences THEN
      RAISE EXCEPTION 'business_conflict_code_regressed: %',target.signature;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.prokind='f'
      AND p.prosrc ~* $pattern$RAISE[[:space:]]+EXCEPTION[^;]*ERRCODE[[:space:]]*=[[:space:]]*'40001'$pattern$) THEN
    RAISE EXCEPTION 'manual_serialization_failure_would_retry';
  END IF;
END;
$catalog$;

DO $fixture$
DECLARE prefix text := gen_random_uuid()::text; actor_auth uuid := gen_random_uuid();
BEGIN
  INSERT INTO public."Organization"(id,name,"legalName") VALUES(prefix,'Conflict fixture','Conflict Fixture AB');
  INSERT INTO public."Brand"("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES(prefix,'Conflict fixture',prefix,'Conflict Fixture AB',true);
  INSERT INTO auth.users(id,email) VALUES(actor_auth,prefix||'@example.invalid');
  INSERT INTO public."User"(id,"authUserId","organizationId",email,"isActive") VALUES(prefix||'-actor',actor_auth,prefix,prefix||'@example.invalid',true);
  INSERT INTO public."Role"(id,"organizationId",name,slug) VALUES(prefix||'-role',prefix,'Conflict fixture','conflict-fixture');
  INSERT INTO public."RolePermission"("roleId",permission) VALUES(prefix||'-role','contracts:update');
  INSERT INTO public."UserRole"("userId","roleId") VALUES(prefix||'-actor',prefix||'-role');
  INSERT INTO public."Property"(id,"organizationId",name,address,city) VALUES(prefix||'-property',prefix,'Original','Testgatan 1','Teststad');
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,address,city)
    VALUES(prefix||'-unit',prefix,prefix||'-property','1','APARTMENT','Testgatan 1','Teststad');
  INSERT INTO public."Listing"(id,"organizationId","unitId",title,slug,description,category,status)
    VALUES(prefix||'-listing',prefix,prefix||'-unit','Original',prefix,'Fixture listing','RENTAL','DRAFT');
  INSERT INTO public."Person"(id,"organizationId","firstName","lastName") VALUES(prefix||'-person',prefix,'Test','Person');
  INSERT INTO public."Application"(id,"organizationId","listingId",status) VALUES(prefix||'-application',prefix,prefix||'-listing','SUBMITTED');
  INSERT INTO public."Contract"(id,"organizationId","unitId","contractNumber","startDate",status,rent)
    VALUES(prefix||'-contract',prefix,prefix||'-unit',prefix,CURRENT_DATE,'DRAFT',5000);
  INSERT INTO public."Termination"(id,"organizationId","contractId","requestedByPersonId","desiredMoveOutDate","earliestEndDate","effectiveEndDate",status)
    VALUES(prefix||'-termination',prefix,prefix||'-contract',prefix||'-person',CURRENT_DATE,CURRENT_DATE,CURRENT_DATE,'REQUESTED');
  INSERT INTO public."MoveInCase"(id,"organizationId","contractId","unitId") VALUES(prefix||'-movein',prefix,prefix||'-contract',prefix||'-unit');
  INSERT INTO public."MoveOutCase"(id,"organizationId","contractId","terminationId","unitId")
    VALUES(prefix||'-moveout',prefix,prefix||'-contract',prefix||'-termination',prefix||'-unit');
  PERFORM set_config('ux.conflict_fixture',prefix,true);
  PERFORM set_config('ux.conflict_auth',actor_auth::text,true);
END;
$fixture$;
SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claim.role','service_role',true), set_config('request.jwt.claims','{"role":"service_role"}',true);
DO $test$
DECLARE prefix text := current_setting('ux.conflict_fixture'); kind text;
BEGIN
  FOREACH kind IN ARRAY ARRAY['property','unit','listing'] LOOP
    BEGIN
      PERFORM public.edit_listing_record(prefix,prefix||'-actor',kind,prefix||'-'||kind,
        '{"name":"Stale","title":"Stale","expectedUpdatedAt":"2000-01-01T00:00:00"}');
      RAISE EXCEPTION 'stale_editor_accepted: %',kind;
    EXCEPTION WHEN SQLSTATE 'PT409' THEN
      IF SQLERRM <> 'optimistic_lock_conflict' THEN RAISE; END IF;
    END;
  END LOOP;
  BEGIN
    PERFORM public.change_application_status(prefix||'-application','RECEIVED','UNDER_REVIEW');
    RAISE EXCEPTION 'stale_application_status_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    IF SQLERRM <> 'optimistic_lock_conflict' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.change_contract_status(prefix||'-contract','APPROVED','DRAFT');
    RAISE EXCEPTION 'stale_contract_status_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    IF SQLERRM <> 'optimistic_lock_conflict' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.change_listing_status(prefix||'-listing','PUBLISHED','DRAFT');
    RAISE EXCEPTION 'stale_listing_status_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    IF SQLERRM <> 'optimistic_lock_conflict' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.create_contract_version(prefix||'-contract','{}',repeat('a',64),-1);
    RAISE EXCEPTION 'stale_contract_version_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    IF SQLERRM <> 'optimistic_lock_conflict' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.send_rental_offer(prefix||'-application',(LOCALTIMESTAMP+interval '1 day')::timestamp,-1);
    RAISE EXCEPTION 'stale_offer_version_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    IF SQLERRM <> 'optimistic_lock_conflict' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.complete_move_in(prefix||'-movein','{}',-1);
    RAISE EXCEPTION 'stale_movein_version_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    IF SQLERRM <> 'optimistic_lock_conflict' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.confirm_contract_termination(prefix||'-termination',-1,NULL);
    RAISE EXCEPTION 'stale_termination_version_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    IF SQLERRM <> 'optimistic_lock_conflict' THEN RAISE; END IF;
  END;
  IF (SELECT name FROM public."Property" WHERE id=prefix||'-property') <> 'Original'
    OR (SELECT title FROM public."Listing" WHERE id=prefix||'-listing') <> 'Original'
    OR (SELECT status FROM public."Application" WHERE id=prefix||'-application') <> 'SUBMITTED'
    OR (SELECT status FROM public."Contract" WHERE id=prefix||'-contract') <> 'DRAFT'
    OR (SELECT status FROM public."Termination" WHERE id=prefix||'-termination') <> 'REQUESTED'
    OR EXISTS (SELECT 1 FROM public."ContractVersion" WHERE "contractId"=prefix||'-contract')
    OR EXISTS (SELECT 1 FROM public."Offer" WHERE "applicationId"=prefix||'-application')
    OR EXISTS (SELECT 1 FROM public."AuditEvent" WHERE "organizationId"=prefix) THEN
    RAISE EXCEPTION 'business_conflict_left_partial_writes';
  END IF;
END;
$test$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',true),
  set_config('request.jwt.claim.sub',current_setting('ux.conflict_auth'),true),
  set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('ux.conflict_auth'))::text,true);
DO $authenticated$
BEGIN
  BEGIN
    PERFORM public.run_admin_move_workflow('move_out',current_setting('ux.conflict_fixture')||'-moveout',-1,'{}');
    RAISE EXCEPTION 'stale_admin_move_version_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    IF SQLERRM <> 'optimistic_lock_conflict' THEN RAISE; END IF;
  END;
END;
$authenticated$;
RESET ROLE;
ROLLBACK;
