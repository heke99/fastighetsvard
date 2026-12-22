BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  property_id text := org_id || '-property';
  unit_id text := org_id || '-unit';
  listing_id text := org_id || '-listing';
  person_id text := org_id || '-person';
  second_person_id text := org_id || '-other';
  application_id text := org_id || '-application';
  viewing_id text := org_id || '-viewing';
  contract_id text := org_id || '-contract';
  termination_id text := org_id || '-termination';
  move_out_id text := org_id || '-move-out';
  first_booking jsonb;
  second_booking jsonb;
  replacement_booking jsonb;
  receipt jsonb;
  first_step jsonb;
  next_step jsonb;
  step_name text;
  staff_auth uuid := gen_random_uuid();
  tenant_auth uuid := gen_random_uuid();
  booking_operation uuid := gen_random_uuid();
  keys_operation uuid := gen_random_uuid();
  first_time timestamptz := date_trunc('milliseconds', clock_timestamp()) + interval '2 days';
  next_time timestamptz := first_time + interval '1 day';
  booking_receipt jsonb;
  projection jsonb;
  checklist jsonb := '{"inspectionCompleted":true,"keysReturned":true,"meterReadingRecorded":true,"settlementReviewed":true}';
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (org_id, 'Test', 'Test AB');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary")
  VALUES (org_id, 'Test', org_id, 'Test AB', true);
  INSERT INTO public."Property" (id,"organizationId",name,address,city)
  VALUES (property_id, org_id, 'Test', 'Testgatan 1', 'Teststad');
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,status,address,city,rent)
  VALUES (unit_id, org_id, property_id, '1', 'OFFICE', 'PUBLISHED', 'Testgatan 1', 'Teststad', 5000);
  INSERT INTO public."Listing" (id,"organizationId","unitId",title,slug,description,category,status,rent)
  VALUES (listing_id, org_id, unit_id, 'Test', listing_id, 'Testlokal', 'COMMERCIAL', 'PUBLISHED', 5000);
  INSERT INTO public."Person" (id,"organizationId","firstName","lastName")
  VALUES (person_id, org_id, 'Test', 'Sökande'), (second_person_id, org_id, 'Andra', 'Sökande');
  INSERT INTO public."Viewing" (id,"organizationId","listingId","startsAt","endsAt","maxAttendees")
  VALUES (viewing_id, org_id, listing_id, CURRENT_TIMESTAMP + INTERVAL '1 day', CURRENT_TIMESTAMP + INTERVAL '25 hours', 1);
  first_booking := public.create_viewing_booking(viewing_id, person_id);
  INSERT INTO public."Application" (id,"organizationId","listingId",status)
  VALUES (application_id, org_id, listing_id, 'VIEWING_OFFERED');
  INSERT INTO public."ApplicationMember" ("applicationId","personId",role)
  VALUES (application_id, person_id, 'MAIN_APPLICANT');
  IF first_booking IS DISTINCT FROM public.create_viewing_booking(viewing_id, person_id) THEN
    RAISE EXCEPTION 'early_booking_not_reused';
  END IF;
  IF (SELECT "applicationId" FROM public."ViewingAttendee" WHERE id = first_booking->>'bookingId')
      IS DISTINCT FROM application_id THEN
    RAISE EXCEPTION 'qualified_application_not_linked_automatically';
  END IF;
  second_booking := public.create_viewing_booking(viewing_id, second_person_id);
  IF first_booking->>'status' <> 'BOOKED' OR second_booking->>'status' <> 'WAITLISTED'
    OR first_booking IS DISTINCT FROM public.create_viewing_booking(viewing_id, person_id)
    OR (SELECT status FROM public."Application" WHERE id = application_id) <> 'VIEWING_BOOKED'
  THEN RAISE EXCEPTION 'viewing_booking_failed'; END IF;
  PERFORM public.cancel_viewing_booking(first_booking->>'bookingId', person_id);
  PERFORM public.cancel_viewing_booking(first_booking->>'bookingId', person_id);
  replacement_booking := public.create_viewing_booking(viewing_id, person_id);
  IF (SELECT status FROM public."ViewingAttendee" WHERE id = second_booking->>'bookingId') <> 'BOOKED'
    OR (SELECT status FROM public."Application" WHERE id = application_id) <> 'VIEWING_OFFERED'
    OR replacement_booking->>'status' <> 'WAITLISTED'
    OR replacement_booking->>'bookingId' = first_booking->>'bookingId'
  THEN RAISE EXCEPTION 'viewing_cancellation_failed'; END IF;

  UPDATE public."Listing" SET status = 'COMPLETED' WHERE id = listing_id;
  PERFORM public.cancel_viewing_booking(second_booking->>'bookingId', second_person_id);
  IF (SELECT status FROM public."ViewingAttendee" WHERE id = replacement_booking->>'bookingId') <> 'WAITLISTED'
    OR (SELECT count(*) FROM public."Notification" WHERE "organizationId" = org_id
      AND "eventType" = 'viewing_waitlist_promoted') <> 1
  THEN RAISE EXCEPTION 'closed_listing_promoted_waitlist'; END IF;

  -- FAD-213: an ended listing neither promotes an existing waitlisted
  -- attendee nor accepts a new booking after cancellation.
  PERFORM public.cancel_viewing_booking(replacement_booking->>'bookingId', person_id);
  BEGIN
    PERFORM public.create_viewing_booking(viewing_id, person_id);
    RAISE EXCEPTION 'closed_listing_accepted_new_booking';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'viewing_closed' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT 1 FROM public."ViewingAttendee" WHERE "viewingId" = viewing_id AND status IN ('BOOKED','WAITLISTED'))
  THEN RAISE EXCEPTION 'closed_listing_retained_cancelled_booking'; END IF;

  UPDATE public."Unit" SET status = 'BLOCKED' WHERE id = unit_id;
  INSERT INTO public."Contract" (id,"organizationId","unitId","contractNumber",status,"startDate","endDate",rent)
  VALUES (contract_id, org_id, unit_id, 'Test', 'ACTIVE', CURRENT_DATE - 60, CURRENT_DATE - 1, 5000),
         (contract_id || '-next', org_id, unit_id, 'Next', 'SENT_FOR_SIGNING', CURRENT_DATE + 10, NULL, 5000);
  INSERT INTO public."Termination" (id,"organizationId","contractId","requestedByPersonId",
    "desiredMoveOutDate","earliestEndDate","effectiveEndDate",status)
  VALUES (termination_id, org_id, contract_id, person_id, CURRENT_DATE - 1, CURRENT_DATE - 1, CURRENT_DATE - 1, 'CONFIRMED');
  INSERT INTO public."MoveOutCase" (id,"organizationId","contractId","terminationId","unitId")
  VALUES (move_out_id, org_id, contract_id, termination_id, unit_id);
  INSERT INTO public."Listing" (id,"organizationId","unitId",title,slug,description,category,status,rent,"moveInDate")
  VALUES (listing_id || '-older', org_id, unit_id, 'Äldre annons', listing_id || '-older', 'Tidigare annons', 'COMMERCIAL', 'PUBLISHED', 5000, CURRENT_DATE - 60),
         (listing_id || '-later', org_id, unit_id, 'Kommande annons', listing_id || '-later', 'Planerad annons', 'COMMERCIAL', 'PUBLISHED', 5000, CURRENT_DATE + 10),
         (listing_id || '-protected', org_id, unit_id, 'Reserverad annons', listing_id || '-protected', 'Planerad annons med aktiv reservation', 'COMMERCIAL', 'PUBLISHED', 5000, NULL);
  INSERT INTO public."Reservation" (id,"organizationId","unitId","listingId","contractId","expiresAt")
  VALUES (org_id || '-next-reservation',org_id,unit_id,listing_id || '-protected',contract_id || '-next',CURRENT_TIMESTAMP+interval '2 days');
  INSERT INTO public."ListingPublication" ("listingId",channel,"publishedAt")
  VALUES (listing_id || '-older','web',CURRENT_TIMESTAMP - interval '60 days'),
         (listing_id || '-later','web',CURRENT_TIMESTAMP);
  BEGIN
    PERFORM public.complete_move_out(move_out_id, checklist);
    RAISE EXCEPTION 'completion_accepted_unverified_checklist';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'move_out_checklist_incomplete' THEN RAISE; END IF;
  END;

  INSERT INTO auth.users(id,email) VALUES
    (staff_auth,org_id||'-staff@example.invalid'),(tenant_auth,org_id||'-tenant@example.invalid');
  INSERT INTO public."User"(id,"authUserId","organizationId","personId",email,"isActive") VALUES
    (org_id||'-staff',staff_auth,org_id,NULL,org_id||'-staff@example.invalid',true),
    (org_id||'-tenant',tenant_auth,org_id,person_id,org_id||'-tenant@example.invalid',true);
  INSERT INTO public."Role"(id,"organizationId",name,slug) VALUES(org_id||'-role',org_id,'Move fixture','move-fixture');
  INSERT INTO public."RolePermission"("roleId",permission) VALUES(org_id||'-role','contracts:update');
  INSERT INTO public."UserRole"("userId","roleId") VALUES(org_id||'-staff',org_id||'-role');

  INSERT INTO public."ContractParty"("contractId","personId",role) VALUES (contract_id,person_id,'TENANT');

  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',tenant_auth)::text, true);
  BEGIN
    PERFORM public.record_current_move_out_step(move_out_id, 'keysReturned', NULL, NULL);
    RAISE EXCEPTION 'resident_recorded_move_out_step';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',staff_auth)::text, true);
  booking_receipt := public.schedule_current_move_out_inspection(termination_id,'FINAL','book',first_time,1,booking_operation);
  IF booking_receipt->>'version' IS DISTINCT FROM '2' THEN
    RAISE EXCEPTION 'inspection_booking_receipt_incorrect';
  END IF;
  BEGIN
    PERFORM public.schedule_current_move_out_inspection(termination_id,'FINAL','reschedule',next_time,1,gen_random_uuid());
    RAISE EXCEPTION 'stale_inspection_reschedule_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.schedule_current_move_out_inspection(termination_id,'PRE_MOVE_OUT','book',first_time,2,gen_random_uuid());
    RAISE EXCEPTION 'K97: simultaneous inspections accepted';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM <> 'inspection_order_invalid' THEN RAISE; END IF;
  END;
  PERFORM public.schedule_current_move_out_inspection(termination_id,'FINAL','reschedule',next_time,2,gen_random_uuid());
  IF booking_receipt IS DISTINCT FROM public.schedule_current_move_out_inspection(termination_id,'FINAL','book',first_time,1,booking_operation) THEN
    RAISE EXCEPTION 'inspection_replay_changed_new_schedule';
  END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',tenant_auth)::text, true);
  SELECT payload->'terminations'->0->'inspections'->0 INTO projection FROM public.current_person_contract_catalog(contract_id);
  IF (projection->>'scheduledAt')::timestamp IS DISTINCT FROM next_time AT TIME ZONE 'UTC'
    OR projection->'history'->0->>'action' IS DISTINCT FROM 'reschedule'
    OR projection->'history'->1->>'action' IS DISTINCT FROM 'book'
    OR projection::text LIKE '%recordedByUserId%' THEN
    RAISE EXCEPTION 'resident_inspection_schedule_projection_incorrect: %',projection;
  END IF;
  BEGIN
    PERFORM public.schedule_current_move_out_inspection(termination_id,'FINAL','cancel',NULL,3,gen_random_uuid());
    RAISE EXCEPTION 'resident_cancelled_inspection';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',staff_auth)::text, true);
  PERFORM public.schedule_current_move_out_inspection(termination_id,'FINAL','cancel',NULL,3,gen_random_uuid());
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',tenant_auth)::text, true);
  SELECT payload->'terminations'->0->'inspections'->0 INTO projection FROM public.current_person_contract_catalog(contract_id);
  IF projection->>'scheduledAt' IS NOT NULL OR projection->'history'->0->>'action' IS DISTINCT FROM 'cancel' THEN
    RAISE EXCEPTION 'resident_inspection_cancellation_missing: %',projection;
  END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',staff_auth)::text, true);

  first_step := public.record_current_move_out_step(move_out_id, 'keysReturned', 'KEY-1', NULL, keys_operation);
  IF first_step IS DISTINCT FROM public.record_current_move_out_step(move_out_id, 'keysReturned', 'KEY-1', NULL, keys_operation)
    OR first_step->>'recordedByUserId' IS DISTINCT FROM org_id||'-staff'
    OR first_step->>'recordedAt' IS NULL OR first_step ? 'evidenceRef' THEN
    RAISE EXCEPTION 'move_out_step_receipt_incorrect';
  END IF;
  BEGIN
    PERFORM public.record_current_move_out_step(move_out_id, 'keysReturned', 'STALE', NULL);
    RAISE EXCEPTION 'stale_move_out_step_saved';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  next_step := public.record_current_move_out_step(move_out_id, 'keysReturned', 'KEY-2', (first_step->>'revision')::uuid);
  IF next_step->>'revision' = first_step->>'revision' OR next_step->>'evidenceRef' <> 'KEY-2' THEN
    RAISE EXCEPTION 'move_out_step_update_not_versioned';
  END IF;
  BEGIN
    PERFORM public.record_current_move_out_step(move_out_id, 'keysReturned', 'KEY-1', NULL);
    RAISE EXCEPTION 'older_signature_unexpectedly_accepted_stale_step';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  IF first_step IS DISTINCT FROM public.record_current_move_out_step(move_out_id, 'keysReturned', 'KEY-1', NULL, keys_operation) THEN
    RAISE EXCEPTION 'move_out_step_history_receipt_missing';
  END IF;
  IF next_step IS DISTINCT FROM public.record_current_move_out_step(move_out_id, 'keysReturned', 'KEY-2', (first_step->>'revision')::uuid) THEN
    RAISE EXCEPTION 'replayed_old_receipt_changed_current_step';
  END IF;
  FOREACH step_name IN ARRAY ARRAY['inspectionCompleted','meterReadingRecorded','settlementReviewed'] LOOP
    PERFORM public.record_current_move_out_step(move_out_id, step_name, NULL, NULL);
  END LOOP;
  BEGIN
    PERFORM public.schedule_current_move_out_inspection(termination_id,'FINAL','book',next_time,4,gen_random_uuid());
    PERFORM public.run_admin_move_workflow('move_out', move_out_id, 5, '{}');
    RAISE EXCEPTION 'K96: completed despite open inspection';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM <> 'inspection_still_booked' THEN RAISE; END IF;
  END;
  receipt := public.run_admin_move_workflow('move_out', move_out_id, 4, '{}');
  IF receipt->>'status' IS DISTINCT FROM 'COMPLETED' OR
    receipt IS DISTINCT FROM public.run_admin_move_workflow('move_out', move_out_id, 4, '{}') THEN
    RAISE EXCEPTION 'move_out_completion_replay_changed';
  END IF;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

  IF receipt IS DISTINCT FROM public.complete_move_out(move_out_id, checklist)
    OR (SELECT status FROM public."Contract" WHERE id = contract_id) <> 'ENDED'
    OR (SELECT status FROM public."Termination" WHERE id = termination_id) <> 'COMPLETED'
    OR (SELECT status FROM public."Unit" WHERE id = unit_id) <> 'BLOCKED'
    OR (SELECT status FROM public."Listing" WHERE id = listing_id || '-older') <> 'PAUSED'
    OR (SELECT status FROM public."Listing" WHERE id = listing_id || '-later') <> 'PUBLISHED'
    OR (SELECT status FROM public."Listing" WHERE id = listing_id || '-protected') <> 'PUBLISHED'
    OR (SELECT status FROM public."Reservation" WHERE id = org_id || '-next-reservation') <> 'ACTIVE'
    OR NOT EXISTS (SELECT 1 FROM public."ListingPublication" WHERE "listingId" = listing_id || '-older' AND "unpublishedAt" IS NOT NULL)
    OR NOT EXISTS (SELECT 1 FROM public."ListingPublication" WHERE "listingId" = listing_id || '-later' AND "unpublishedAt" IS NULL)
    OR (SELECT count(*) FROM public."OutboxEvent" WHERE "aggregateId" = listing_id || '-older' AND "eventType" = 'listing.status_changed') <> 1
    OR (SELECT count(*) FROM public."ContractStatusEvent" WHERE "contractId" = contract_id AND "toStatus" = 'ENDED') <> 1
  THEN RAISE EXCEPTION 'move_out_not_idempotent'; END IF;
END
$test$;

ROLLBACK;
