-- Run against an isolated Supabase test database. All writes are rolled back.
BEGIN;

DO $test$
DECLARE
  v_org text := gen_random_uuid()::text;
  v_owner text := v_org || '-owner';
  v_other_owner text := v_org || '-other-owner';
  v_auth_id uuid := gen_random_uuid();
  v_other_auth_id uuid := gen_random_uuid();
  v_property text := v_org || '-property';
  v_other_property text := v_org || '-other-property';
  v_unit text := v_org || '-unit';
  v_listing text := v_org || '-listing';
  v_owner_role text;
  v_version timestamp := timestamp '2000-01-01';
  v_published_version timestamp;
  v_media_revision text;
  v_operation_id uuid := gen_random_uuid();
  v_pause_id uuid := gen_random_uuid();
  v_receipt jsonb;
  v_message text;
BEGIN
  SELECT id INTO STRICT v_owner_role FROM public."Role"
  WHERE slug = 'property-owner' AND "organizationId" IS NULL;
  INSERT INTO public."Organization" (id, name, "legalName")
  VALUES (v_org, 'Listing receipt test', 'Listing receipt test AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (v_org, 'Listing receipt test', v_org, 'Listing receipt test AB', true);
  INSERT INTO auth.users (id, email)
  VALUES (v_auth_id, v_owner || '@example.test'), (v_other_auth_id, v_other_owner || '@example.test');
  INSERT INTO public."User" (id, "authUserId", "organizationId", email, "isActive")
  VALUES (v_owner, v_auth_id, v_org, v_owner || '@example.test', true),
    (v_other_owner, v_other_auth_id, v_org, v_other_owner || '@example.test', true);
  INSERT INTO public."Property" (id, "organizationId", name, address, city)
  VALUES (v_property, v_org, 'Assigned', 'Testgatan 1', 'Teststad'),
    (v_other_property, v_org, 'Other', 'Testgatan 2', 'Teststad');
  INSERT INTO public."UserRole" ("userId", "roleId", "propertyId")
  VALUES (v_owner, v_owner_role, v_property), (v_other_owner, v_owner_role, v_property);
  INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, address, city, rent)
  VALUES (v_unit, v_org, v_property, '1', 'APARTMENT', 'Testgatan 1', 'Teststad', 5000);
  INSERT INTO public."Listing" (id, "organizationId", "unitId", title, slug, description, category, "updatedAt")
  VALUES (v_listing, v_org, v_unit, 'Testannons', v_listing, 'Beskrivning till testannonsen', 'RENTAL', v_version);
  INSERT INTO public."UnitMedia" (id, "unitId", kind, url)
  VALUES (v_org || '-image', v_unit, 'IMAGE', '/test-listing-receipt-image');

  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claim.sub', v_auth_id::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', v_auth_id)::text, true);
  SET LOCAL ROLE authenticated;
  v_media_revision := public.current_listing_publication_readiness(v_listing)->>'mediaRevision';
  IF v_media_revision IS NULL THEN RAISE EXCEPTION 'expected a reviewed media revision'; END IF;

  -- The first call persists. A lost response leaves the browser with the original request.
  v_receipt := public.change_listing_status_once(v_listing, 'DRAFT', 'PUBLISHED', v_version, v_media_revision, v_operation_id);
  IF v_receipt->>'status' IS DISTINCT FROM 'PUBLISHED'
    OR public.change_listing_status_once(v_listing, 'DRAFT', 'PUBLISHED', v_version, v_media_revision, v_operation_id) IS DISTINCT FROM v_receipt THEN
    RAISE EXCEPTION 'exact retry did not return the saved publication receipt';
  END IF;

  BEGIN
    PERFORM public.change_listing_status_once(v_listing, 'DRAFT', 'PUBLISHED', v_version, repeat('0', 64), v_operation_id);
    RAISE EXCEPTION 'the same request key accepted a changed media review';
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'idempotency_key_reused_with_different_request' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.change_listing_status_once(v_listing, 'DRAFT', 'PUBLISHED', v_version, v_media_revision, gen_random_uuid());
    RAISE EXCEPTION 'a new request bypassed the listing version';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'optimistic_lock_conflict' THEN RAISE; END IF;
  END;

  PERFORM set_config('request.jwt.claim.sub', v_other_auth_id::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', v_other_auth_id)::text, true);
  BEGIN
    PERFORM public.change_listing_status_once(v_listing, 'DRAFT', 'PUBLISHED', v_version, v_media_revision, v_operation_id);
    RAISE EXCEPTION 'another authorized owner received the original actor receipt';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'optimistic_lock_conflict' THEN RAISE; END IF;
  END;

  RESET ROLE;
  IF NOT EXISTS (
    SELECT 1 FROM public."ListingPublication"
    WHERE "listingId" = v_listing AND channel = 'web'
      AND id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  ) THEN
    RAISE EXCEPTION 'first web publication did not receive a generated UUID';
  END IF;
  SELECT "updatedAt" INTO STRICT v_published_version FROM public."Listing" WHERE id = v_listing;
  UPDATE public."UnitMedia" SET caption = 'Ny bildtext' WHERE id = v_org || '-image';
  PERFORM set_config('request.jwt.claim.sub', v_auth_id::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', v_auth_id)::text, true);
  SET LOCAL ROLE authenticated;
  IF public.change_listing_status_once(v_listing, 'PUBLISHED', 'PAUSED', v_published_version, NULL, v_pause_id)->>'status' IS DISTINCT FROM 'PAUSED' THEN
    RAISE EXCEPTION 'a subsequent legitimate status change was not recorded';
  END IF;
  IF public.change_listing_status_once(v_listing, 'DRAFT', 'PUBLISHED', v_version, v_media_revision, v_operation_id) IS DISTINCT FROM v_receipt THEN
    RAISE EXCEPTION 'a later status change or media edit invalidated a committed receipt';
  END IF;

  RESET ROLE;
  UPDATE public."UserRole" SET "propertyId" = v_other_property WHERE "userId" = v_owner AND "roleId" = v_owner_role;
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.change_listing_status_once(v_listing, 'DRAFT', 'PUBLISHED', v_version, v_media_revision, v_operation_id);
    RAISE EXCEPTION 'a receipt was returned after property access was removed';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'listing_not_found' THEN RAISE; END IF;
  END;
  RESET ROLE;

  IF (SELECT status FROM public."Listing" WHERE id = v_listing) IS DISTINCT FROM 'PAUSED'
    OR (SELECT COUNT(*) FROM public."ListingPublication" WHERE "listingId" = v_listing AND channel = 'web') <> 1
    OR (SELECT COUNT(*) FROM public."AuditEvent" WHERE "organizationId" = v_org AND "entityId" = v_listing AND action = 'listing_status_changed') <> 2
    OR (SELECT COUNT(*) FROM public."OutboxEvent" WHERE "organizationId" = v_org AND "aggregateId" = v_listing AND "eventType" = 'listing.status_changed') <> 2
    OR (SELECT COUNT(*) FROM public."OutboxEvent" WHERE "organizationId" = v_org AND "aggregateId" = v_listing AND "eventType" = 'listing.published' AND "webhookEligible") <> 1
    OR (SELECT COUNT(*) FROM public."OperationIdempotency" WHERE "organizationId" = v_org AND "operation" = 'listing.status.change') <> 2
    OR NOT EXISTS (
      SELECT 1 FROM public."OperationIdempotency" WHERE "organizationId" = v_org AND "actorId" = v_owner
        AND "operation" = 'listing.status.change' AND "idempotencyKey" = v_operation_id::text
        AND status = 'COMPLETED' AND "responseStatus" = 200 AND "responseBody" = v_receipt
    ) THEN
    RAISE EXCEPTION 'listing status, publication, audit, webhook intent and receipt did not persist exactly once per operation';
  END IF;
END;
$test$;

ROLLBACK;
