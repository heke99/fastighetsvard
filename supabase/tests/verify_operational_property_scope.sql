-- Run against an isolated Supabase test database. All writes are rolled back.
BEGIN;

DO $test$
DECLARE
  v_prefix text := gen_random_uuid()::text;
  v_org text := v_prefix || '-org';
  v_auth_id uuid := gen_random_uuid();
  v_owner_role text;
  v_context jsonb;
  v_offer_review jsonb;
  v_reviewed_a timestamp;
  v_current_a timestamp;
  v_reviewed_b timestamp;
  v_reviewed_media text;
  v_unit_hold public."UnitStatus";
  v_message text;
BEGIN
  SELECT id INTO STRICT v_owner_role FROM public."Role"
  WHERE slug = 'property-owner' AND "organizationId" IS NULL;
  INSERT INTO public."Organization" (id, name, "legalName")
  VALUES (v_org, 'Scope test', 'Scope test AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (v_org, 'Scope test', 'scope-test', 'Scope test AB', true);
  INSERT INTO auth.users (id, email) VALUES (v_auth_id, v_prefix || '@example.test');
  INSERT INTO public."User" (id, "authUserId", "organizationId", email, "isActive")
  VALUES (v_prefix || '-owner', v_auth_id, v_org, v_prefix || '@example.test', true);
  INSERT INTO public."Property" (id, "organizationId", name, address, city)
  VALUES (v_prefix || '-a', v_org, 'A', 'Testgatan 1', 'Teststad'),
         (v_prefix || '-b', v_org, 'B', 'Testgatan 2', 'Teststad');
  INSERT INTO public."UserRole" ("userId", "roleId", "propertyId")
  VALUES (v_prefix || '-owner', v_owner_role, v_prefix || '-a');
  INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, address, city, rent)
  VALUES (v_prefix || '-unit-a', v_org, v_prefix || '-a', '1', 'APARTMENT', 'Testgatan 1', 'Teststad', 5000),
         (v_prefix || '-unit-b', v_org, v_prefix || '-b', '2', 'APARTMENT', 'Testgatan 2', 'Teststad', 5000);
  INSERT INTO public."Listing" (id, "organizationId", "unitId", title, slug, description, category, "updatedAt")
  VALUES (v_prefix || '-listing-a', v_org, v_prefix || '-unit-a', 'A', 'a', 'Beskrivning A', 'RENTAL', timestamp '2000-01-01'),
         (v_prefix || '-listing-b', v_org, v_prefix || '-unit-b', 'B', 'b', 'Beskrivning B', 'RENTAL', timestamp '2000-01-01');
  INSERT INTO public."UnitMedia" (id, "unitId", kind, url, "storageKey")
  VALUES (v_prefix || '-media-a', v_prefix || '-unit-a', 'IMAGE', '/test-a', v_org || '/' || v_prefix || '-unit-a/image/' || v_prefix || '-media-a.png'),
         (v_prefix || '-media-b', v_prefix || '-unit-b', 'IMAGE', '/test-b', v_org || '/' || v_prefix || '-unit-b/image/' || v_prefix || '-media-b.png');
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName")
  VALUES (v_prefix || '-applicant', v_org, 'Test', 'Sökande');
  INSERT INTO public."Application" (id, "organizationId", "listingId", status)
  VALUES (v_prefix || '-application-a', v_org, v_prefix || '-listing-a', 'SUBMITTED'),
         (v_prefix || '-application-b', v_org, v_prefix || '-listing-b', 'SUBMITTED');
  INSERT INTO public."ApplicationMember" ("applicationId", "personId", role)
  VALUES (v_prefix || '-application-a', v_prefix || '-applicant', 'MAIN_APPLICANT');

  SELECT "updatedAt" INTO STRICT v_reviewed_a FROM public."Listing" WHERE id = v_prefix || '-listing-a';
  SELECT "updatedAt" INTO STRICT v_reviewed_b FROM public."Listing" WHERE id = v_prefix || '-listing-b';
  UPDATE public."Listing" SET description = 'Uppdaterad beskrivning A'
  WHERE id = v_prefix || '-listing-a'
  RETURNING "updatedAt" INTO STRICT v_current_a;

  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claim.sub', v_auth_id::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', v_auth_id)::text, true);

  SET LOCAL ROLE authenticated;
  IF public.delete_listing_media_once(v_prefix || '-media-b', ARRAY[v_prefix || '-media-b']) THEN
    RAISE EXCEPTION 'media removal escaped the assigned property';
  END IF;
  IF public.delete_listing_media_once(v_prefix || '-media-a', ARRAY[v_prefix || '-stale']) THEN
    RAISE EXCEPTION 'Stale media order allowed removal';
  END IF;
  IF NOT public.delete_listing_media_once(v_prefix || '-media-a', ARRAY[v_prefix || '-media-a']) THEN
    RAISE EXCEPTION 'media removal did not return a receipt';
  END IF;
  IF NOT public.delete_listing_media_once(v_prefix || '-media-a', ARRAY[v_prefix || '-media-a']) THEN
    RAISE EXCEPTION 'retry after a committed media removal did not return the same receipt';
  END IF;
  RESET ROLE;
  IF EXISTS (SELECT 1 FROM public."UnitMedia" WHERE id = v_prefix || '-media-a')
     OR NOT EXISTS (SELECT 1 FROM public."UnitMedia" WHERE id = v_prefix || '-media-b')
     OR (SELECT COUNT(*) FROM public."AuditEvent" WHERE "organizationId" = v_org
         AND "entityId" = v_prefix || '-media-a' AND action = 'delete') <> 1
     OR NOT EXISTS (SELECT 1 FROM public."ListingMediaDeletion"
       WHERE "storageKey" = v_org || '/' || v_prefix || '-unit-a/image/' || v_prefix || '-media-a.png') THEN
    RAISE EXCEPTION 'media removal, cleanup intent and single audit did not persist together';
  END IF;
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  SET LOCAL ROLE service_role;
  BEGIN
    PERFORM public.append_listing_media(v_org, v_prefix || '-unit-a', v_prefix || '-media-a', 'IMAGE',
      v_org || '/' || v_prefix || '-unit-a/image/' || v_prefix || '-media-a.png');
    RAISE EXCEPTION 'a removed upload could be restored by a delayed finalization';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'media_removed' THEN RAISE; END IF;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', v_auth_id)::text, true);
  SET LOCAL ROLE authenticated;

  v_context := public.current_user_context();
  IF v_context->'permissions' IS DISTINCT FROM '[]'::jsonb
      OR v_context->'roleSlugs' IS DISTINCT FROM '["property-scoped-staff"]'::jsonb
      OR NOT COALESCE(v_context->'propertyPermissions' @> jsonb_build_array(jsonb_build_object(
        'propertyId', v_prefix || '-a', 'permissions', jsonb_build_array('listings:create', 'applications:update')
      )), false) THEN
    RAISE EXCEPTION 'property role did not produce a separate scoped context';
  END IF;
  IF public.app_has_permission('listings:update') OR public.app_has_permission('reports:read') THEN
    RAISE EXCEPTION 'property role granted organization-wide access';
  END IF;

  BEGIN
    PERFORM public.change_listing_status_versioned(v_prefix || '-listing-a', 'DRAFT', 'PUBLISHED', v_reviewed_a);
    RAISE EXCEPTION 'a stale listing version was published';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'optimistic_lock_conflict' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.change_listing_status_versioned(v_prefix || '-listing-b', 'DRAFT', 'PUBLISHED', v_reviewed_b);
    RAISE EXCEPTION 'versioned publication succeeded outside the assigned property';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'listing_not_found' THEN RAISE; END IF;
  END;
  IF public.current_listing_publication_readiness(v_prefix || '-listing-b') IS NOT NULL THEN
    RAISE EXCEPTION 'publication preflight escaped the assigned property';
  END IF;

  RESET ROLE;
  UPDATE public."Unit" SET status = 'BLOCKED' WHERE id = v_prefix || '-unit-a';
  SET LOCAL ROLE authenticated;
  IF NOT COALESCE(public.current_listing_publication_readiness(v_prefix || '-listing-a')->'blockers'
      @> '["listing_unit_unavailable"]'::jsonb, false) THEN
    RAISE EXCEPTION 'preflight did not report the blocked unit';
  END IF;
  BEGIN
    PERFORM public.change_listing_status_versioned(
      v_prefix || '-listing-a', 'DRAFT', 'PUBLISHED',
      v_current_a
    );
    RAISE EXCEPTION 'the blocked unit was published';
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'listing_unit_unavailable' THEN RAISE; END IF;
  END;
  RESET ROLE;
  UPDATE public."Unit" SET status = 'DRAFT' WHERE id = v_prefix || '-unit-a';
  SET LOCAL ROLE authenticated;
  v_reviewed_media := public.current_listing_publication_readiness(v_prefix || '-listing-a')->>'mediaRevision';
  RESET ROLE;
  INSERT INTO public."UnitMedia" (id, "unitId", kind, url)
  VALUES (v_prefix || '-later-photo', v_prefix || '-unit-a', 'IMAGE', '/later-photo');
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.change_listing_status_versioned(
      v_prefix || '-listing-a', 'DRAFT', 'PUBLISHED', v_current_a, v_reviewed_media
    );
    RAISE EXCEPTION 'a new photo was published using a stale review';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'listing_media_review_changed' THEN RAISE; END IF;
  END;
  v_reviewed_media := public.current_listing_publication_readiness(v_prefix || '-listing-a')->>'mediaRevision';
  IF public.change_listing_status_versioned(
    v_prefix || '-listing-a', 'DRAFT', 'PUBLISHED',
    v_current_a, v_reviewed_media
  )->>'status' IS DISTINCT FROM 'PUBLISHED' THEN
    RAISE EXCEPTION 'owner could not publish an assigned property';
  END IF;
  RESET ROLE;
  IF NOT EXISTS (
    SELECT 1 FROM public."OutboxEvent" WHERE "organizationId" = v_org
      AND "eventType" = 'listing.published' AND "aggregateId" = v_prefix || '-listing-a'
      AND "webhookEligible"
  ) THEN
    RAISE EXCEPTION 'publication_did_not_enqueue_documented_event';
  END IF;
  SET LOCAL ROLE authenticated;
  IF public.change_application_status(v_prefix || '-application-a', 'SUBMITTED', 'RECEIVED')->>'status' <> 'RECEIVED' THEN
    RAISE EXCEPTION 'owner could not review an assigned application';
  END IF;
  PERFORM public.change_application_status(v_prefix || '-application-a', 'RECEIVED', 'UNDER_REVIEW');
  v_offer_review := public.review_current_rental_offer(v_prefix || '-application-a');
  IF (v_offer_review->>'rent')::numeric IS DISTINCT FROM 5000::numeric
    OR public.review_current_rental_offer(v_prefix || '-application-b') IS NOT NULL THEN
    RAISE EXCEPTION 'offer review returned incorrect or unscoped terms';
  END IF;
  RESET ROLE;
  UPDATE public."Listing" SET rent = 5200, "moveInDate" = CURRENT_TIMESTAMP + interval '10 days'
  WHERE id = v_prefix || '-listing-a';
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.send_reviewed_rental_offer(v_prefix || '-application-a', (CURRENT_TIMESTAMP + interval '1 day')::timestamp,
      (v_offer_review->>'applicationVersion')::integer, (v_offer_review->>'rent')::numeric, (v_offer_review->>'startsAt')::timestamp, (v_offer_review->>'deposit')::numeric, (v_offer_review->>'noticePeriodMonths')::integer);
    RAISE EXCEPTION 'stale rent and start date could be sent';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'optimistic_lock_conflict' THEN RAISE; END IF;
  END;
  v_offer_review := public.review_current_rental_offer(v_prefix || '-application-a');
  RESET ROLE;
  UPDATE public."Unit" SET deposit = 0, "noticePeriodMonths" = 2 WHERE id = v_prefix || '-unit-a';
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.send_reviewed_rental_offer(v_prefix || '-application-a', (CURRENT_TIMESTAMP + interval '1 day')::timestamp,
      (v_offer_review->>'applicationVersion')::integer, (v_offer_review->>'rent')::numeric,
      (v_offer_review->>'startsAt')::timestamp, NULL, 2);
    RAISE EXCEPTION 'K110: null deposit treated as zero';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
  END;
  BEGIN
    PERFORM public.send_reviewed_rental_offer(v_prefix || '-application-a', (CURRENT_TIMESTAMP + interval '1 day')::timestamp,
      (v_offer_review->>'applicationVersion')::integer, (v_offer_review->>'rent')::numeric,
      (v_offer_review->>'startsAt')::timestamp, 0, 3);
    RAISE EXCEPTION 'K110: stale notice period accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
  END;
  v_offer_review := public.review_current_rental_offer(v_prefix || '-application-a');
  RESET ROLE;
  FOREACH v_unit_hold IN ARRAY ARRAY['BLOCKED', 'RENOVATING', 'NOT_RENTABLE', 'ARCHIVED', 'SOLD']::public."UnitStatus"[]
  LOOP
    UPDATE public."Unit" SET status = v_unit_hold WHERE id = v_prefix || '-unit-a';
    SET LOCAL ROLE authenticated;
    BEGIN
      PERFORM public.send_reviewed_rental_offer(
        v_prefix || '-application-a', (CURRENT_TIMESTAMP + interval '1 day')::timestamp,
        (v_offer_review->>'applicationVersion')::integer, (v_offer_review->>'rent')::numeric,
        (v_offer_review->>'startsAt')::timestamp, (v_offer_review->>'deposit')::numeric, (v_offer_review->>'noticePeriodMonths')::integer
      );
      RAISE EXCEPTION 'a held unit received an offer: %', v_unit_hold;
    EXCEPTION WHEN exclusion_violation THEN
      GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
      IF v_message <> 'unit_not_available' THEN RAISE; END IF;
    END;
    RESET ROLE;
    IF EXISTS (SELECT 1 FROM public.published_listing_catalog WHERE id = v_prefix || '-listing-a') OR
      EXISTS (SELECT 1 FROM public."Offer" WHERE "applicationId" = v_prefix || '-application-a') OR
      (SELECT status FROM public."Unit" WHERE id = v_prefix || '-unit-a') IS DISTINCT FROM v_unit_hold THEN
      RAISE EXCEPTION 'a refused offer changed the unit or opened the listing: %', v_unit_hold;
    END IF;
  END LOOP;
  UPDATE public."Unit" SET status = 'PUBLISHED' WHERE id = v_prefix || '-unit-a';
  SET LOCAL ROLE authenticated;
  IF public.send_reviewed_rental_offer(v_prefix || '-application-a', (CURRENT_TIMESTAMP + interval '1 day')::timestamp,
      (v_offer_review->>'applicationVersion')::integer, (v_offer_review->>'rent')::numeric,
      (v_offer_review->>'startsAt')::timestamp, (v_offer_review->>'deposit')::numeric, (v_offer_review->>'noticePeriodMonths')::integer)->>'status' IS DISTINCT FROM 'SENT' THEN
    RAISE EXCEPTION 'owner could not send the reviewed offer';
  END IF;
  RESET ROLE;
  IF NOT EXISTS (
    SELECT 1 FROM public."Offer" WHERE "applicationId" = v_prefix || '-application-a'
      AND "offeredRent" = (v_offer_review->>'rent')::numeric
      AND "offeredStartDate" = (v_offer_review->>'startsAt')::timestamp
      AND "offeredDeposit" = 0 AND "offeredNoticePeriodMonths" = 2
  ) THEN
    RAISE EXCEPTION 'the sent terms differed from the reviewed snapshot';
  END IF;
  SET LOCAL ROLE authenticated;

  BEGIN
    PERFORM public.change_listing_status(v_prefix || '-listing-b', 'DRAFT', 'PUBLISHED');
    RAISE EXCEPTION 'scoped owner published outside the assigned property';
  EXCEPTION WHEN insufficient_privilege THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'permission_denied' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.change_application_status(v_prefix || '-application-b', 'SUBMITTED', 'RECEIVED');
    RAISE EXCEPTION 'scoped owner reviewed outside the assigned property';
  EXCEPTION WHEN insufficient_privilege THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'permission_denied' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.send_rental_offer(v_prefix || '-application-b', (CURRENT_TIMESTAMP + interval '1 day')::timestamp);
    RAISE EXCEPTION 'legacy offer still executable';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.send_reviewed_rental_offer(v_prefix || '-application-b', (CURRENT_TIMESTAMP + interval '1 day')::timestamp,1,1,CURRENT_TIMESTAMP::timestamp,NULL,2);
    RAISE EXCEPTION 'scoped owner offered outside the assigned property';
  EXCEPTION WHEN no_data_found THEN
    IF SQLERRM <> 'application_not_found' THEN RAISE; END IF;
  END;

  RESET ROLE;
  INSERT INTO public."UserRole" ("userId", "roleId") VALUES (v_prefix || '-owner', v_owner_role);
  SET LOCAL ROLE authenticated;
  IF NOT public.app_has_permission('listings:create') OR NOT public.app_has_permission('applications:read') THEN
    RAISE EXCEPTION 'organization owner lacks operational permissions';
  END IF;
  IF public.change_listing_status(v_prefix || '-listing-b', 'DRAFT', 'PUBLISHED')->>'status' <> 'PUBLISHED' THEN
    RAISE EXCEPTION 'organization owner could not publish across properties';
  END IF;
  RESET ROLE;
  UPDATE public."Listing" SET "publishAt" = CURRENT_TIMESTAMP + interval '1 day'
  WHERE id = v_prefix || '-listing-b';
  SET LOCAL ROLE authenticated;
  IF public.current_listing_publication_readiness(v_prefix || '-listing-b')->>'visibleFrom' IS NULL
      OR EXISTS (SELECT 1 FROM public.published_listing_catalog WHERE id = v_prefix || '-listing-b') THEN
    RAISE EXCEPTION 'future publication was not reported and hidden consistently';
  END IF;
  RESET ROLE;
END;
$test$;

ROLLBACK;
