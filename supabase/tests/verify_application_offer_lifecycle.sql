-- Transactional fixture for the canonical application and offer commands.
BEGIN;

DO $test$
DECLARE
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
  PERFORM public.submit_application_supplement(v_app, 'Den tjugonde passar.');
  IF NOT EXISTS (SELECT 1 FROM public."ApplicationStatusEvent" WHERE "applicationId" = v_app
                 AND "toStatus" = 'UNDER_REVIEW' AND comment = 'Den tjugonde passar.') THEN
    RAISE EXCEPTION 'supplement_response_missing';
  END IF;
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);

  v_offer := public.send_rental_offer(v_app, (CURRENT_TIMESTAMP + interval '1 day')::timestamp)->>'offerId';
  UPDATE public."Offer" SET "expiresAt" = CURRENT_TIMESTAMP - interval '1 minute' WHERE id = v_offer;
  v_offer := public.send_rental_offer(v_app, (CURRENT_TIMESTAMP + interval '1 day')::timestamp)->>'offerId';
  IF NOT EXISTS (SELECT 1 FROM public."Offer" WHERE "applicationId" = v_app AND status = 'EXPIRED') THEN
    RAISE EXCEPTION 'old_offer_not_expired';
  END IF;

  v_second_offer := public.send_rental_offer(v_other_app, (CURRENT_TIMESTAMP + interval '1 day')::timestamp)->>'offerId';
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
