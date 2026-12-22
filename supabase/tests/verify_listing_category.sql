BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  owner_id text := org_id || '-owner';
  owner_auth uuid := gen_random_uuid();
  applicant_auth uuid := gen_random_uuid();
  person_id text := org_id || '-person';
  property_id text := org_id || '-property';
  legacy_listing text := org_id || '-legacy-listing';
  legacy_application text := org_id || '-legacy-application';
  legacy_draft text := org_id || '-legacy-draft';
  residential_listing text;
  commercial_listing text;
  fixture record;
  unit_id text;
  listing_id text;
  operation_id text;
  expected_category public."ListingCategory";
  values jsonb;
  receipt jsonb;
  readiness jsonb;
  terms jsonb;
  offer jsonb;
  accepted jsonb;
  consent_payload jsonb := jsonb_build_object('consentVersion', 'privacy-notice-ack-v1', 'consentTextHash', repeat('a', 64));
  housing_payload jsonb;
  office_payload jsonb;
BEGIN
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (org_id, 'Test', 'Test AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (org_id, 'Test', org_id, 'Test AB', true);
  INSERT INTO public."Property" (id, "organizationId", name, address, city)
  VALUES (property_id, org_id, 'Test', 'Testgata 1', 'Teststad');
  INSERT INTO auth.users (id, email)
  VALUES (owner_auth, owner_id || '@example.test'), (applicant_auth, person_id || '@example.test');
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName")
  VALUES (person_id, org_id, 'Syntetisk', 'Sökande');
  INSERT INTO public."User" (id, "authUserId", "organizationId", "personId", email, "isActive", "emailVerifiedAt")
  VALUES (owner_id, owner_auth, org_id, NULL, owner_id || '@example.test', true, CURRENT_TIMESTAMP),
    (person_id || '-user', applicant_auth, org_id, person_id, person_id || '@example.test', true, CURRENT_TIMESTAMP);
  INSERT INTO public."UserRole" ("userId", "roleId", "propertyId")
  SELECT owner_id, id, property_id FROM public."Role" WHERE slug = 'property-owner' AND "organizationId" IS NULL;

  FOR fixture IN SELECT * FROM (VALUES
    ('APARTMENT', 'RENTAL'), ('STUDENT', 'RENTAL'), ('SHORT_TERM', 'RENTAL'),
    ('COMMERCIAL', 'COMMERCIAL'), ('OFFICE', 'COMMERCIAL'), ('RETAIL', 'COMMERCIAL'), ('WAREHOUSE', 'COMMERCIAL')
  ) AS mapping (type, category) LOOP
    unit_id := org_id || '-' || fixture.type;
    operation_id := gen_random_uuid()::text;
    expected_category := fixture.category::public."ListingCategory";
    INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, address, city, rent)
    VALUES (unit_id, org_id, property_id, fixture.type, fixture.type::public."UnitType", 'Testgata 1', 'Teststad', 5000);
    values := jsonb_build_object('title', fixture.type || ' test', 'description', 'Syntetisk annons',
      'category', CASE WHEN expected_category = 'RENTAL' THEN 'COMMERCIAL' ELSE 'RENTAL' END);
    PERFORM set_config('request.jwt.claim.role', 'service_role', true);
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    SET LOCAL ROLE service_role;
    receipt := public.create_admin_listing_once(org_id, owner_id, operation_id, unit_id, unit_id, values);
    IF receipt->>'category' IS DISTINCT FROM fixture.category OR receipt->>'status' IS DISTINCT FROM 'DRAFT'
      OR public.create_admin_listing_once(org_id, owner_id, operation_id, unit_id, unit_id || '-retry', values) IS DISTINCT FROM receipt THEN
      RAISE EXCEPTION 'draft was not normalized or idempotent for %', fixture.type;
    END IF;
    RESET ROLE;
    listing_id := receipt->>'id';
    IF fixture.type = 'OFFICE' THEN commercial_listing := listing_id; END IF;
    IF fixture.type = 'APARTMENT' THEN residential_listing := listing_id; END IF;
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', owner_auth::text, true);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', owner_auth)::text, true);
    SET LOCAL ROLE authenticated;
    readiness := public.current_listing_publication_readiness(listing_id);
    IF readiness->'blockers' IS DISTINCT FROM '[]'::jsonb OR public.change_listing_status_once(listing_id,
      'DRAFT', 'PUBLISHED', (readiness->>'updatedAt')::timestamp, readiness->>'mediaRevision', gen_random_uuid())->>'status'
      IS DISTINCT FROM 'PUBLISHED' THEN RAISE EXCEPTION 'matching listing failed publication for %', fixture.type; END IF;
    RESET ROLE;
    SET LOCAL ROLE anon;
    IF NOT EXISTS (SELECT 1 FROM public.published_listing_catalog l WHERE l.id = listing_id AND l.category = expected_category) THEN
      RAISE EXCEPTION 'published listing was missing from expected public category for %', fixture.type;
    END IF;
    RESET ROLE;
  END LOOP;

  INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, status, address, city, rent)
  VALUES (legacy_listing || '-unit', org_id, property_id, 'legacy', 'OFFICE', 'PUBLISHED', 'Testgata 2', 'Teststad', 5000),
    (legacy_draft || '-unit', org_id, property_id, 'legacy-draft', 'APARTMENT', 'DRAFT', 'Testgata 3', 'Teststad', 5000);
  INSERT INTO public."Listing" (id, "organizationId", "unitId", title, slug, description, category, status)
  VALUES (legacy_listing, org_id, legacy_listing || '-unit', 'Äldre annons', legacy_listing, 'Syntetisk äldre annons', 'RENTAL', 'PUBLISHED'),
    (legacy_draft, org_id, legacy_draft || '-unit', 'Äldre utkast', legacy_draft, 'Syntetiskt äldre utkast', 'COMMERCIAL', 'DRAFT');
  INSERT INTO public."Application" (id, "organizationId", "listingId", "mainApplicantPersonId", status)
  VALUES (legacy_application, org_id, legacy_listing, person_id, 'UNDER_REVIEW');
  INSERT INTO public."ApplicationMember" ("applicationId", "personId", role)
  VALUES (legacy_application, person_id, 'MAIN_APPLICANT');

  SET LOCAL ROLE authenticated;
  readiness := public.current_listing_publication_readiness(legacy_draft);
  BEGIN
    PERFORM public.change_listing_status_once(legacy_draft, 'DRAFT', 'PUBLISHED',
      (readiness->>'updatedAt')::timestamp, readiness->>'mediaRevision', gen_random_uuid());
    RAISE EXCEPTION 'mismatched legacy draft was published';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'listing_category_mismatch' THEN RAISE; END IF;
  END;

  IF public.current_listing_publication_readiness(legacy_listing)->'blockers' IS DISTINCT FROM '["listing_category_mismatch"]'::jsonb THEN
    RAISE EXCEPTION 'owner did not see the category mismatch blocker';
  END IF;
  terms := public.review_current_rental_offer(legacy_application);
  offer := public.send_reviewed_rental_offer(legacy_application, (CURRENT_TIMESTAMP + interval '1 day')::timestamp,
    (terms->>'applicationVersion')::integer, (terms->>'rent')::numeric, (terms->>'startsAt')::timestamp, (terms->>'deposit')::numeric, (terms->>'noticePeriodMonths')::integer);
  IF offer->>'status' IS DISTINCT FROM 'SENT' THEN RAISE EXCEPTION 'legacy offer flow was interrupted'; END IF;

  PERFORM set_config('request.jwt.claim.sub', applicant_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', applicant_auth)::text, true);
  housing_payload := consent_payload || jsonb_build_object('employment', 'anstalld', 'monthlyIncome', 25000);
  office_payload := consent_payload || jsonb_build_object('message', 'Syntetisk lokalansökan för verksamheten');
  BEGIN
    PERFORM public.submit_rental_application(legacy_listing, person_id, housing_payload, 'mismatched', 'mismatched');
    RAISE EXCEPTION 'mismatched listing still accepts new applications';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'listing_not_open' THEN RAISE; END IF;
  END;
  IF public.submit_rental_application(residential_listing, person_id, housing_payload, 'housing', 'housing')->>'status' IS DISTINCT FROM 'SUBMITTED'
    OR public.submit_rental_application(commercial_listing, person_id, office_payload, 'commercial', 'commercial')->>'status' IS DISTINCT FROM 'SUBMITTED' THEN
    RAISE EXCEPTION 'normal rental or commercial application failed';
  END IF;
  accepted := public.accept_rental_offer(offer->>'offerId', person_id, NULL, gen_random_uuid()::text, repeat('b', 64));
  RESET ROLE;
  IF NOT EXISTS (SELECT 1 FROM public."Contract" WHERE id = accepted->>'contractId' AND type = 'COMMERCIAL'
      AND status = 'SENT_FOR_SIGNING') OR (SELECT category FROM public."Listing" WHERE id = legacy_listing) IS DISTINCT FROM 'RENTAL' THEN
    RAISE EXCEPTION 'legacy offer did not preserve the old listing and use the physical object contract type';
  END IF;
  SET LOCAL ROLE anon;
  IF EXISTS (SELECT 1 FROM public.published_listing_catalog WHERE id = legacy_listing) THEN
    RAISE EXCEPTION 'mismatched legacy listing is still public';
  END IF;
  RESET ROLE;
END;
$test$;

ROLLBACK;
