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
  v_app text := v_org || '-application';
  v_viewings text[];
  v_review jsonb;
  v_decisions jsonb;
  v_result jsonb;
  v_op uuid := gen_random_uuid();
  v_start timestamp;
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

  FOR i IN 1..4 LOOP
    v_start := CURRENT_TIMESTAMP + i * interval '1 day';
    PERFORM set_config('request.jwt.claims', v_claims[1], true);
    v_viewings[i] := public.schedule_listing_viewing(v_listing, 'GROUP', v_start, v_start+interval '1 hour',1,'Entré');
    IF i IN (2,3) THEN
      PERFORM set_config('request.jwt.claims', v_claims[2], true);
      PERFORM public.create_viewing_booking(v_viewings[i],v_people[2]);
    END IF;
    PERFORM set_config('request.jwt.claims', v_claims[3], true);
    PERFORM public.create_viewing_booking(v_viewings[i],v_people[3]);
    IF i=1 THEN
      PERFORM set_config('request.jwt.claims', v_claims[4], true);
      PERFORM public.create_viewing_booking(v_viewings[i],v_people[4]);
    END IF;
  END LOOP;
  RESET ROLE;
  UPDATE public."ViewingAttendee" SET "applicationId"=NULL WHERE "viewingId"=v_viewings[4];
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', v_claims[3], true);
  BEGIN
    PERFORM public.withdraw_rental_application(v_app,v_people[3]);
    RAISE EXCEPTION 'K105: legacy command silently withdrew with linked bookings';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    IF SQLERRM <> 'withdrawal_viewings_changed' THEN RAISE; END IF;
  END;
  v_review := public.current_person_application_detail(v_app)->'withdrawalViewings';
  IF jsonb_array_length(v_review) IS DISTINCT FROM 3 THEN RAISE EXCEPTION 'linked bookings missing'; END IF;
  SELECT jsonb_agg((item-'startsAt') || jsonb_build_object('choice',CASE WHEN position=3 THEN 'keep' ELSE 'cancel' END) ORDER BY position)
    INTO v_decisions FROM jsonb_array_elements(v_review) WITH ORDINALITY AS rows(item,position);
  BEGIN
    PERFORM public.withdraw_rental_application(v_app,v_people[3],NULL,v_decisions-1,v_op);
    RAISE EXCEPTION 'incomplete decisions accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
  END;
  BEGIN
    PERFORM public.withdraw_rental_application(v_app,v_people[3],NULL,jsonb_set(v_decisions,'{1,version}','42'),v_op);
    RAISE EXCEPTION 'stale viewing version accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
  END;
  PERFORM set_config('request.jwt.claims', v_claims[4], true);
  BEGIN
    PERFORM public.withdraw_rental_application(v_app,v_people[3],NULL,v_decisions,v_op);
    RAISE EXCEPTION 'wrong person accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claims', v_claims[3], true);
  BEGIN
    v_result := public.withdraw_rental_application(v_app,v_people[3],NULL,
      jsonb_set(jsonb_set(v_decisions,'{0,choice}','"keep"'),'{1,choice}','"keep"'),v_op);
    RESET ROLE;
    IF v_result->>'kept' IS DISTINCT FROM '3' OR NOT EXISTS (
      SELECT FROM public."ViewingAttendee" WHERE "viewingId"=v_viewings[1]
        AND "personId"=v_people[3] AND status='BOOKED' AND "applicationId" IS NULL
    ) THEN RAISE EXCEPTION 'kept confirmed booking lost'; END IF;
    RAISE EXCEPTION USING ERRCODE='P0011', MESSAGE='rollback keep-all fixture';
  EXCEPTION WHEN SQLSTATE 'P0011' THEN NULL;
  END;
  v_result := public.withdraw_rental_application(v_app,v_people[3],NULL,v_decisions,v_op);
  IF v_result->>'status' IS DISTINCT FROM 'WITHDRAWN' OR v_result->>'kept' IS DISTINCT FROM '1'
    OR v_result->>'cancelled' IS DISTINCT FROM '2'
    OR v_result IS DISTINCT FROM public.withdraw_rental_application(v_app,v_people[3],NULL,v_decisions,v_op) THEN
    RAISE EXCEPTION 'withdrawal receipt or replay invalid';
  END IF;
  RESET ROLE;
  IF (SELECT status FROM public."Application" WHERE id=v_app) IS DISTINCT FROM 'WITHDRAWN'
    OR (SELECT count(*) FROM public."ViewingAttendee" WHERE "personId"=v_people[3] AND status='CANCELLED'
        AND "viewingId" IN (v_viewings[1],v_viewings[2])) <> 2
    OR NOT EXISTS (SELECT FROM public."ViewingAttendee" WHERE "personId"=v_people[3] AND status='WAITLISTED'
        AND "viewingId"=v_viewings[3] AND "applicationId" IS NULL)
    OR NOT EXISTS (SELECT FROM public."ViewingAttendee" WHERE "personId"=v_people[3] AND status='BOOKED'
        AND "viewingId"=v_viewings[4] AND "applicationId" IS NULL)
    OR NOT EXISTS (SELECT FROM public."ViewingAttendee" WHERE "personId"=v_people[4] AND status='BOOKED'
        AND "viewingId"=v_viewings[1])
    OR (SELECT count(*) FROM public."Notification" WHERE "organizationId"=v_org AND "eventType"='viewing_waitlist_promoted') <> 1
    OR (SELECT count(*) FROM public."OutboxEvent" WHERE "organizationId"=v_org AND payload->>'kind'='viewing_waitlist_promoted') <> 1
    OR (SELECT count(*) FROM public."AuditEvent" WHERE "organizationId"=v_org AND action='application_withdrawn') <> 1
  THEN RAISE EXCEPTION 'withdrawal did not preserve the chosen bookings or promote exactly once'; END IF;
  -- A deliberately retained queue position still advances without reopening the withdrawn case.
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', v_claims[2], true);
  PERFORM public.cancel_viewing_booking(public.create_viewing_booking(v_viewings[3],v_people[2])->>'bookingId',v_people[2]);
  RESET ROLE;
  IF NOT EXISTS (SELECT FROM public."ViewingAttendee" WHERE "viewingId"=v_viewings[3]
      AND "personId"=v_people[3] AND status='BOOKED' AND "applicationId" IS NULL)
    OR (SELECT status FROM public."Application" WHERE id=v_app) IS DISTINCT FROM 'WITHDRAWN'
    OR (SELECT count(*) FROM public."Notification" WHERE "organizationId"=v_org
      AND "personId"=v_people[3] AND "eventType"='viewing_waitlist_promoted') <> 1
  THEN RAISE EXCEPTION 'retained queue promotion changed the application or duplicated notification'; END IF;
END
$test$;

ROLLBACK;
