BEGIN;

DO $test$
DECLARE
  v_org text := gen_random_uuid()::text;
  v_listing text := v_org || '-listing';
  v_owner_role text;
  v_auth uuid;
  v_claims text[] := ARRAY[]::text[];
  v_people text[] := ARRAY[]::text[];
  v_version timestamp;
  v_viewing text;
  v_parallel text;
  v_starts_at timestamp;
  v_booked jsonb;
  v_oldest jsonb;
  v_later jsonb;
  v_newcomer jsonb;
  v_receipt jsonb;
BEGIN
  SELECT id INTO STRICT v_owner_role FROM public."Role"
  WHERE slug = 'property-owner' AND "organizationId" IS NULL;
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (v_org, 'Test', 'Test AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (v_org, 'Test', v_org, 'Test AB', true);
  INSERT INTO public."Property" (id, "organizationId", name, address, city)
  VALUES (v_org || '-property', v_org, 'Test', 'Testgatan 1', 'Teststad');
  INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, address, city, rent)
  VALUES (v_org || '-unit', v_org, v_org || '-property', '1', 'APARTMENT', 'Testgatan 1', 'Teststad', 5000);
  INSERT INTO public."Listing" (id, "organizationId", "unitId", title, slug, description, category, status, rent)
  VALUES (v_listing, v_org, v_org || '-unit', 'Testannons', v_listing, 'Testbeskrivning', 'RENTAL', 'DRAFT', 5000)
  RETURNING "updatedAt" INTO STRICT v_version;

  FOR v_actor IN 1..5 LOOP
    v_auth := gen_random_uuid();
    v_claims[v_actor] := jsonb_build_object('role', 'authenticated', 'sub', v_auth)::text;
    INSERT INTO auth.users (id, email) VALUES (v_auth, v_auth || '@example.test');
    IF v_actor > 1 THEN
      v_people[v_actor] := v_org || '-person-' || v_actor;
      INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName")
      VALUES (v_people[v_actor], v_org, 'Test', 'Sökande');
    END IF;
    INSERT INTO public."User" (id, "authUserId", "organizationId", "personId", email, "isActive", "emailVerifiedAt")
    VALUES (v_org || '-user-' || v_actor, v_auth, v_org, v_people[v_actor], v_auth || '@example.test', true, CURRENT_TIMESTAMP);
  END LOOP;
  INSERT INTO public."UserRole" ("userId", "roleId", "propertyId")
  VALUES (v_org || '-user-1', v_owner_role, v_org || '-property');
  INSERT INTO public."Application" (id, "organizationId", "listingId", status)
  VALUES (v_org || '-application', v_org, v_listing, 'QUALIFIED');
  INSERT INTO public."ApplicationMember" ("applicationId", "personId", role)
  VALUES (v_org || '-application', v_people[3], 'MAIN_APPLICANT');

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', v_claims[1], true);
  PERFORM public.change_listing_status_versioned(v_listing, 'DRAFT', 'PUBLISHED', v_version);

  FOR v_case IN 1..2 LOOP
    v_starts_at := CURRENT_TIMESTAMP + v_case * interval '1 day';
    PERFORM set_config('request.jwt.claims', v_claims[1], true);
    v_viewing := public.schedule_listing_viewing(v_listing, 'GROUP', v_starts_at,
      v_starts_at + interval '1 hour', 1, 'Testgatan 1');
    PERFORM set_config('request.jwt.claims', v_claims[2], true);
    v_booked := public.create_viewing_booking(v_viewing, v_people[2]);
    PERFORM set_config('request.jwt.claims', v_claims[3], true);
    v_oldest := public.create_viewing_booking(v_viewing, v_people[3]);
    PERFORM set_config('request.jwt.claims', v_claims[4], true);
    v_later := public.create_viewing_booking(v_viewing, v_people[4]);
    IF v_booked->>'status' IS DISTINCT FROM 'BOOKED' OR v_oldest->>'status' IS DISTINCT FROM 'WAITLISTED'
      OR v_later->>'status' IS DISTINCT FROM 'WAITLISTED' THEN
      RAISE EXCEPTION 'viewing queue fixture did not fill the single seat';
    END IF;

    PERFORM set_config('request.jwt.claims', v_claims[1], true);
    v_parallel := public.schedule_listing_viewing(v_listing, 'GROUP', v_starts_at+interval '15 minutes',
      v_starts_at+interval '75 minutes', 1, 'Annan entré');
    PERFORM set_config('request.jwt.claims', v_claims[2], true);
    BEGIN
      PERFORM public.create_viewing_booking(v_parallel,v_people[2]);
      RAISE EXCEPTION 'K106: parallel booking for same attendee accepted';
    EXCEPTION WHEN SQLSTATE 'PT409' THEN
      IF SQLERRM <> 'viewing_attendee_overlap' THEN RAISE; END IF;
    END;
    IF v_case = 2 THEN
      PERFORM set_config('request.jwt.claims', v_claims[1], true);
      BEGIN
        PERFORM public.change_listing_viewing_schedule(v_viewing,v_listing,0,gen_random_uuid()::text,
          'reschedule','Flytt',v_starts_at-interval '1 day',v_starts_at-interval '23 hours','Testgatan 1');
        RAISE EXCEPTION 'K106: rescheduling double-booked an attendee';
      EXCEPTION WHEN SQLSTATE 'PT409' THEN
        IF SQLERRM <> 'viewing_attendee_overlap' THEN RAISE; END IF;
      END;
    END IF;
    RESET ROLE;
    -- Assign distinct queue times because both receipts use this transaction's timestamp.
    UPDATE public."ViewingAttendee" SET "createdAt" = CURRENT_TIMESTAMP - interval '1 second'
    WHERE id = v_oldest->>'bookingId';
    SELECT "updatedAt" INTO STRICT v_version FROM public."Listing" WHERE id = v_listing;
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', v_claims[1], true);
    PERFORM public.change_listing_status_versioned(v_listing, 'PUBLISHED', 'PAUSED', v_version);
    PERFORM set_config('request.jwt.claims', v_claims[2], true);
    PERFORM public.cancel_viewing_booking(v_booked->>'bookingId', v_people[2]);
    PERFORM set_config('request.jwt.claims', v_claims[3], true);
    IF public.create_viewing_booking(v_viewing, v_people[3]) IS DISTINCT FROM v_oldest THEN
      RAISE EXCEPTION 'the hidden listing changed the stored waitlist receipt';
    END IF;
    PERFORM set_config('request.jwt.claims', v_claims[5], true);
    BEGIN
      PERFORM public.create_viewing_booking(v_viewing, v_people[5]);
      RAISE EXCEPTION 'a new booking was accepted while the listing was hidden';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM <> 'viewing_closed' THEN RAISE; END IF;
    END;

    RESET ROLE;
    IF (SELECT count(*) FROM public."Notification" WHERE "organizationId" = v_org
      AND "eventType" = 'viewing_waitlist_promoted') <> (v_case - 1) * 2 THEN
      RAISE EXCEPTION 'an attendee was notified of a promotion while the listing was hidden';
    END IF;
    SELECT "updatedAt" INTO STRICT v_version FROM public."Listing" WHERE id = v_listing;
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', v_claims[1], true);
    PERFORM public.change_listing_status_versioned(v_listing, 'PAUSED', 'PUBLISHED', v_version);

    RESET ROLE;
    IF (SELECT status FROM public."ViewingAttendee" WHERE id=v_oldest->>'bookingId') IS DISTINCT FROM 'BOOKED'
       OR (SELECT count(*) FROM public."Notification" WHERE "organizationId"=v_org
         AND "eventType"='viewing_waitlist_promoted') <> (v_case-1)*2+1 THEN
      RAISE EXCEPTION 'K104: publication alone must promote and notify the first waiter';
    END IF;
    SET LOCAL ROLE authenticated;
    IF v_case = 1 THEN
      PERFORM set_config('request.jwt.claims', v_claims[3], true);
      v_receipt := public.create_viewing_booking(v_viewing, v_people[3]);
      IF v_receipt IS DISTINCT FROM v_oldest || '{"status":"BOOKED"}'::jsonb THEN
        RAISE EXCEPTION 'retry after reopen did not promote the first waiter with the same booking ID';
      END IF;
    END IF;
    PERFORM set_config('request.jwt.claims', v_claims[5], true);
    v_newcomer := public.create_viewing_booking(v_viewing, v_people[5]);
    IF v_newcomer->>'status' IS DISTINCT FROM 'WAITLISTED' THEN
      RAISE EXCEPTION 'a newcomer took the reopened seat before a queued attendee';
    END IF;
    PERFORM set_config('request.jwt.claims', v_claims[3], true);
    IF public.create_viewing_booking(v_viewing, v_people[3]) IS DISTINCT FROM v_oldest || '{"status":"BOOKED"}'::jsonb THEN
      RAISE EXCEPTION 'the promoted receipt changed on repeat';
    END IF;
    PERFORM set_config('request.jwt.claims', v_claims[4], true);
    IF public.create_viewing_booking(v_viewing, v_people[4]) IS DISTINCT FROM v_later THEN
      RAISE EXCEPTION 'a later waiter advanced beyond capacity or ahead of the first waiter';
    END IF;

    RESET ROLE;
    IF (SELECT status FROM public."Application" WHERE id = v_org || '-application') IS DISTINCT FROM 'VIEWING_BOOKED' THEN
      RAISE EXCEPTION 'the promoted attendee application did not advance';
    END IF;
    -- Ensure the ordering of original waiters versus the newcomer is explicit within this fixture.
    UPDATE public."ViewingAttendee" SET "createdAt" = CURRENT_TIMESTAMP - interval '1 millisecond'
    WHERE id = v_later->>'bookingId';
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', v_claims[3], true);
    v_receipt := public.cancel_viewing_booking(v_oldest->>'bookingId', v_people[3]);
    IF public.cancel_viewing_booking(v_oldest->>'bookingId', v_people[3]) IS DISTINCT FROM v_receipt THEN
      RAISE EXCEPTION 'repeated cancellation changed its receipt';
    END IF;
    PERFORM set_config('request.jwt.claims', v_claims[4], true);
    IF public.create_viewing_booking(v_viewing, v_people[4]) IS DISTINCT FROM v_later || '{"status":"BOOKED"}'::jsonb THEN
      RAISE EXCEPTION 'cancellation did not advance the next waiter on a public listing';
    END IF;
    RESET ROLE;
    IF (SELECT count(*) FROM public."ViewingAttendee" WHERE "viewingId" = v_viewing AND status = 'BOOKED') <> 1
      OR (SELECT count(*) FROM public."Notification" WHERE "organizationId" = v_org
        AND "eventType" = 'viewing_waitlist_promoted') <> v_case * 2
      OR (SELECT count(*) FROM public."OutboxEvent" WHERE "organizationId" = v_org
        AND payload->>'kind' = 'viewing_waitlist_promoted') <> v_case * 2 THEN
      RAISE EXCEPTION 'the capacity, promotion notifications or transactional mail intent were incorrect';
    END IF;
    SET LOCAL ROLE authenticated;
  END LOOP;
  RESET ROLE;
END
$test$;

ROLLBACK;
