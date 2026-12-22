BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  property_id text := org_id || '-property';
  unit_id text := org_id || '-unit';
  contract_id text := org_id || '-contract';
  listing_id text := org_id || '-listing';
  application_id text := org_id || '-application';
  tenant_id text := org_id || '-tenant';
  applicant_id text := org_id || '-applicant';
  tenant_auth uuid := gen_random_uuid();
  applicant_auth uuid := gen_random_uuid();
  staff_auth uuid := gen_random_uuid();
  last_day date := (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date + 75;
  first_day date := last_day + 1;
  notice_id text;
  notice_version integer;
  review jsonb;
  offer jsonb;
  accepted jsonb;
  acceptance_key text := gen_random_uuid()::text;
  exclusion_name text;
  session_role text := 'authenticated';
  expiry timestamp := CURRENT_TIMESTAMP + interval '1 day';
  successor_id text;
  expiry_result jsonb;
BEGIN
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (org_id, 'Test', 'Test AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (org_id, 'Test', org_id, 'Test AB', true);
  INSERT INTO public."Property" (id, "organizationId", name, address, city, "publiclyListed")
  VALUES (property_id, org_id, 'Test', 'Testgatan 1', 'Teststad', true);
  INSERT INTO auth.users (id, email)
  VALUES (tenant_auth, org_id || '-tenant@example.test'), (staff_auth, org_id || '-staff@example.test'),
    (applicant_auth, org_id || '-applicant@example.test');
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName")
  VALUES (tenant_id, org_id, 'Syntetisk', 'Hyresgäst'), (applicant_id, org_id, 'Syntetisk', 'Sökande');
  INSERT INTO public."User" (id, "authUserId", "organizationId", "personId", email, "isActive")
  VALUES (org_id || '-tenant-user', tenant_auth, org_id, tenant_id, org_id || '-tenant@example.test', true),
    (org_id || '-applicant-user', applicant_auth, org_id, applicant_id, org_id || '-applicant@example.test', true),
    (org_id || '-staff', staff_auth, org_id, NULL, org_id || '-staff@example.test', true);
  INSERT INTO public."Role" (id, "organizationId", name, slug)
  VALUES (org_id || '-role', org_id, 'Move fixture', 'move-fixture');
  INSERT INTO public."RolePermission" ("roleId", permission)
  VALUES (org_id || '-role', 'contracts:update'), (org_id || '-role', 'offers:create');
  INSERT INTO public."UserRole" ("userId", "roleId") VALUES (org_id || '-staff', org_id || '-role');
  INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, status, address, city, rent)
  VALUES (unit_id, org_id, property_id, '1', 'APARTMENT', 'RENTED', 'Testgatan 1', 'Teststad', 5000);
  INSERT INTO public."Contract" (id, "organizationId", "unitId", "contractNumber", status, "startDate", rent, "noticePeriodMonths")
  VALUES (contract_id, org_id, unit_id, 'TEST-1', 'ACTIVE', last_day - 180, 5000, 0);
  INSERT INTO public."ContractParty" ("contractId", "personId", role) VALUES (contract_id, tenant_id, 'TENANT');
  INSERT INTO public."Listing" (id, "organizationId", "unitId", title, slug, description, category, status, "moveInDate")
  VALUES (listing_id, org_id, unit_id, 'Testannons', listing_id, 'Syntetisk testannons', 'RENTAL', 'PUBLISHED', last_day);
  INSERT INTO public."Application" (id, "organizationId", "listingId", "mainApplicantPersonId", status)
  VALUES (application_id, org_id, listing_id, applicant_id, 'UNDER_REVIEW');
  INSERT INTO public."ApplicationMember" ("applicationId", "personId", role)
  VALUES (application_id, applicant_id, 'MAIN_APPLICANT');

  PERFORM set_config('request.jwt.claim.role', session_role, true);
  PERFORM set_config('request.jwt.claim.sub', tenant_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', session_role, 'sub', tenant_auth)::text, true);
  SET LOCAL ROLE authenticated;
  notice_id := public.request_contract_termination(contract_id, tenant_id, last_day, 'Syntetisk uppsägning',
    false, NULL, gen_random_uuid()::text, repeat('a', 64))->>'terminationId';
  RESET ROLE;
  SELECT version INTO STRICT notice_version FROM public."Termination" WHERE id = notice_id;

  -- The pending notice is still open-ended even if a writer attempts to set
  -- the derived end directly on the contract row.
  UPDATE public."Contract" SET "confirmedTerminationEndsOn" = last_day WHERE id = contract_id;
  IF (SELECT "confirmedTerminationEndsOn" FROM public."Contract" WHERE id = contract_id) IS NOT NULL THEN
    RAISE EXCEPTION 'a pending date became binding without confirmation';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', staff_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', session_role, 'sub', staff_auth)::text, true);
  SET LOCAL ROLE authenticated;
  review := public.review_current_rental_offer(application_id);
  BEGIN
    PERFORM public.send_reviewed_rental_offer(application_id, expiry, (review->>'applicationVersion')::integer,
      (review->>'rent')::numeric, (review->>'startsAt')::timestamp, (review->>'deposit')::numeric, (review->>'noticePeriodMonths')::integer);
    RAISE EXCEPTION 'a pending notice permitted a new offer';
  EXCEPTION WHEN exclusion_violation THEN
    IF SQLERRM <> 'unit_not_available' THEN RAISE; END IF;
  END;
  IF public.run_admin_move_workflow('confirm_termination', notice_id, notice_version, '{}')->>'status'
    IS DISTINCT FROM 'CONFIRMED' THEN RAISE EXCEPTION 'expected ordinary notice confirmation'; END IF;
  BEGIN
    PERFORM public.send_reviewed_rental_offer(application_id, expiry, (review->>'applicationVersion')::integer,
      (review->>'rent')::numeric, (review->>'startsAt')::timestamp, (review->>'deposit')::numeric, (review->>'noticePeriodMonths')::integer);
    RAISE EXCEPTION 'old offer review bypassed the newly confirmed first day';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    IF SQLERRM <> 'optimistic_lock_conflict' THEN RAISE; END IF;
  END;
  review := public.review_current_rental_offer(application_id);
  IF (review->>'startsAt')::date IS DISTINCT FROM first_day THEN RAISE EXCEPTION 'offer start and confirmed rental period overlap'; END IF;
  offer := public.send_reviewed_rental_offer(application_id, expiry, (review->>'applicationVersion')::integer,
    (review->>'rent')::numeric, (review->>'startsAt')::timestamp, (review->>'deposit')::numeric, (review->>'noticePeriodMonths')::integer);
  IF offer->>'status' IS DISTINCT FROM 'SENT' THEN RAISE EXCEPTION 'confirmed notice did not permit a future offer'; END IF;
  RESET ROLE;

  -- The old contract owns its entire last Swedish day. An afternoon start
  -- on that same date must also fail the database exclusion directly.
  BEGIN
    INSERT INTO public."Contract" (id, "organizationId", "unitId", "contractNumber", status, "startDate", rent)
    VALUES (org_id || '-overlap', org_id, unit_id, 'OVERLAP', 'SENT_FOR_SIGNING', last_day + time '12:00', 5000);
    RAISE EXCEPTION 'the last day was shared by two binding contracts';
  EXCEPTION WHEN exclusion_violation THEN
    GET STACKED DIAGNOSTICS exclusion_name = CONSTRAINT_NAME;
    IF exclusion_name <> 'Contract_non_overlapping_binding_periods' THEN RAISE; END IF;
  END;

  -- The staff-facing cancel command is for pending notices. A legacy service
  -- command can also undo an approved notice and must respect existing leases.
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  SET LOCAL ROLE service_role;
  IF public.cancel_contract_termination(notice_id, 'Syntetiskt återtagande före acceptans')->>'status' IS DISTINCT FROM 'CANCELLED' THEN
    RAISE EXCEPTION 'a confirmed notice could not be withdrawn before the replacement became binding';
  END IF;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.role', session_role, true);
  PERFORM set_config('request.jwt.claim.sub', applicant_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', session_role, 'sub', applicant_auth)::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.accept_rental_offer(offer->>'offerId', applicant_id, NULL, acceptance_key, repeat('b', 64));
    RAISE EXCEPTION 'offer acceptance relied on a cancelled notice';
  EXCEPTION WHEN exclusion_violation THEN
    IF SQLERRM <> 'unit_has_binding_contract' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claim.sub', tenant_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', session_role, 'sub', tenant_auth)::text, true);
  notice_id := public.request_contract_termination(contract_id, tenant_id, last_day, 'Ny syntetisk uppsägning',
    false, NULL, gen_random_uuid()::text, repeat('c', 64))->>'terminationId';
  RESET ROLE;
  SELECT version INTO STRICT notice_version FROM public."Termination" WHERE id = notice_id;
  PERFORM set_config('request.jwt.claim.sub', staff_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', session_role, 'sub', staff_auth)::text, true);
  SET LOCAL ROLE authenticated;
  PERFORM public.run_admin_move_workflow('confirm_termination', notice_id, notice_version, '{}');
  PERFORM set_config('request.jwt.claim.sub', applicant_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', session_role, 'sub', applicant_auth)::text, true);
  accepted := public.accept_rental_offer(offer->>'offerId', applicant_id, NULL, acceptance_key, repeat('b', 64));
  IF accepted->>'contractId' IS NULL
    OR public.accept_rental_offer(offer->>'offerId', applicant_id, NULL, acceptance_key, repeat('b', 64)) IS DISTINCT FROM accepted THEN
    RAISE EXCEPTION 'future acceptance failed or returned a different receipt';
  END IF;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  SET LOCAL ROLE service_role;
  BEGIN
    PERFORM public.cancel_contract_termination(notice_id, 'Syntetiskt återtagande efter acceptans');
    RAISE EXCEPTION 'withdrawal created overlapping binding periods';
  EXCEPTION WHEN exclusion_violation THEN
    IF SQLERRM <> 'termination_conflicts_with_binding_contract' THEN RAISE; END IF;
  END;
  RESET ROLE;

  IF NOT EXISTS (SELECT 1 FROM public."Contract" WHERE id = contract_id AND status = 'ACTIVE'
      AND "endDate" IS NULL AND "confirmedTerminationEndsOn" = last_day)
    OR NOT EXISTS (SELECT 1 FROM public."Contract" WHERE id = accepted->>'contractId' AND status = 'SENT_FOR_SIGNING'
      AND "startDate"::date = first_day)
    OR NOT EXISTS (SELECT 1 FROM public."Termination" WHERE id = notice_id AND status = 'CONFIRMED')
    OR (SELECT COUNT(*) FROM public."Reservation" WHERE "unitId" = unit_id AND status = 'ACTIVE') <> 1
    OR (SELECT COUNT(*) FROM public."Offer" WHERE "applicationId" = application_id AND status = 'ACCEPTED') <> 1 THEN
    RAISE EXCEPTION 'old tenant, notice, accepted offer, reservation and pending successor do not agree';
  END IF;

  successor_id := accepted->>'contractId';
  IF EXISTS (SELECT 1 FROM public.published_listing_catalog WHERE id = listing_id) THEN
    RAISE EXCEPTION 'reserved successor remained open for applications';
  END IF;
  UPDATE public."Reservation" SET "expiresAt" = CURRENT_TIMESTAMP - interval '1 minute' WHERE "contractId" = successor_id;
  UPDATE public."SigningSession" SET "expiresAt" = CURRENT_TIMESTAMP - interval '1 minute' WHERE "contractId" = successor_id;
  BEGIN
    UPDATE public."Unit" SET status = 'BLOCKED' WHERE id = unit_id;
    SET LOCAL ROLE service_role;
    PERFORM public.expire_unsigned_rental_reservation(org_id, unit_id);
    RESET ROLE;
    IF NOT EXISTS (SELECT 1 FROM public."Unit" WHERE id = unit_id AND status = 'BLOCKED')
      OR EXISTS (SELECT 1 FROM public.published_listing_catalog WHERE id = listing_id) THEN
      RAISE EXCEPTION 'expired future reservation overrode the operational hold';
    END IF;
    RAISE EXCEPTION 'restore hold fixture' USING ERRCODE = 'P9999';
  EXCEPTION WHEN SQLSTATE 'P9999' THEN NULL;
  END;
  BEGIN
    UPDATE public."Contract" SET "endDate" = first_day + 7 WHERE id = successor_id;
    INSERT INTO public."Contract" (id, "organizationId", "unitId", "contractNumber", status, "startDate", rent)
    VALUES (org_id || '-later-binding', org_id, unit_id, 'LATER-BINDING', 'SIGNED', first_day + 8, 5000);
    SET LOCAL ROLE service_role;
    PERFORM public.expire_unsigned_rental_reservation(org_id, unit_id);
    RESET ROLE;
    IF NOT EXISTS (SELECT 1 FROM public."Unit" WHERE id = unit_id AND status = 'CONTRACT_SENT')
      OR NOT EXISTS (SELECT 1 FROM public."Contract" WHERE id = org_id || '-later-binding' AND status = 'SIGNED')
      OR EXISTS (SELECT 1 FROM public.published_listing_catalog WHERE id = listing_id) THEN
      RAISE EXCEPTION 'expired future reservation reopened a unit with a later signed contract';
    END IF;
    RAISE EXCEPTION 'restore binding fixture' USING ERRCODE = 'P9999';
  EXCEPTION WHEN SQLSTATE 'P9999' THEN NULL;
  END;

  SET LOCAL ROLE service_role;
  expiry_result := public.reconcile_unsigned_rental_reservations(50);
  PERFORM public.expire_unsigned_rental_reservation(org_id, unit_id);
  RESET ROLE;
  IF (expiry_result->>'expired')::integer < 1
    OR NOT EXISTS (SELECT 1 FROM public."Contract" WHERE id = successor_id AND status = 'RESCINDED')
    OR NOT EXISTS (SELECT 1 FROM public."Contract" WHERE id = contract_id AND status = 'ACTIVE')
    OR NOT EXISTS (SELECT 1 FROM public."Reservation" WHERE "contractId" = successor_id AND status = 'EXPIRED')
    OR NOT EXISTS (SELECT 1 FROM public."Application" WHERE id = application_id AND status = 'UNDER_REVIEW')
    OR NOT EXISTS (SELECT 1 FROM public."Unit" WHERE id = unit_id AND status = 'RENTED')
    OR NOT EXISTS (SELECT 1 FROM public.published_listing_catalog WHERE id = listing_id AND "moveInDate"::date = first_day)
    OR (SELECT count(*) FROM public."AuditEvent" WHERE "entityId" = successor_id
      AND action = 'unsigned_rental_reservation_expired') <> 1 THEN
    RAISE EXCEPTION 'expired future reservation did not restore the next available published date exactly once';
  END IF;

  -- The confirmed notice can shorten the binding period. It cannot extend a
  -- previously signed fixed timestamp, even with approved notice that day.
  INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, status, address, city, rent)
  VALUES (org_id || '-fixed', org_id, property_id, '2', 'APARTMENT', 'RENTED', 'Testgatan 2', 'Teststad', 5000);
  INSERT INTO public."Contract" (id, "organizationId", "unitId", "contractNumber", status, "startDate", "endDate", rent)
  VALUES (org_id || '-fixed-old', org_id, org_id || '-fixed', 'FIXED-OLD', 'ACTIVE', last_day - 180, last_day + time '12:00', 5000),
    (org_id || '-fixed-next', org_id, org_id || '-fixed', 'FIXED-NEXT', 'SIGNED', last_day + time '12:00', NULL, 5000);
  INSERT INTO public."Termination" ("organizationId", "contractId", "requestedByPersonId", status,
    "desiredMoveOutDate", "earliestEndDate", "effectiveEndDate")
  VALUES (org_id, org_id || '-fixed-old', tenant_id, 'REQUESTED', last_day, last_day, last_day)
  RETURNING id, version INTO notice_id, notice_version;
  PERFORM set_config('request.jwt.claim.role', session_role, true);
  PERFORM set_config('request.jwt.claim.sub', staff_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', session_role, 'sub', staff_auth)::text, true);
  SET LOCAL ROLE authenticated;
  IF public.run_admin_move_workflow('confirm_termination', notice_id, notice_version, '{}')->>'status'
    IS DISTINCT FROM 'CONFIRMED' THEN RAISE EXCEPTION 'notice on the fixed last day was rejected'; END IF;
  RESET ROLE;
  IF NOT EXISTS (SELECT 1 FROM public."Contract" WHERE id = org_id || '-fixed-old'
      AND "confirmedTerminationEndsOn" = last_day AND "endDate" = last_day + time '12:00') THEN
    RAISE EXCEPTION 'a notice changed the contracted fixed boundary';
  END IF;
END;
$test$;

ROLLBACK;
