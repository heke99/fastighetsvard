-- Run against an isolated Supabase test database with the migrations applied.
-- All fixtures and application submissions are rolled back.
BEGIN;

DO $test$
DECLARE
  v_prefix text := gen_random_uuid()::text;
  v_scenario record;
  v_auth uuid := gen_random_uuid();
  v_unit_id text;
  v_listing_id text;
  v_contract_id text;
  v_result jsonb;
  v_catalog_open boolean;
  v_submit_open boolean;
  v_catalog_rent numeric;
  v_catalog_price numeric;
  v_today timestamp := CURRENT_TIMESTAMP;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

  INSERT INTO public."Organization" (id, name, "legalName")
  VALUES (v_prefix, 'Listing test', 'Listing test AB');
  INSERT INTO public."Brand" (id, "organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (v_prefix || '-brand', v_prefix, 'Listing test', 'listing-test', 'Listing test AB', true);
  INSERT INTO public."Property" (id, "organizationId", name, address, city, "publiclyListed")
  VALUES (v_prefix || '-property', v_prefix, 'Property', 'Testgatan 1', 'Teststad', true);
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName")
  VALUES (v_prefix || '-person', v_prefix, 'Test', 'Person');
  INSERT INTO auth.users (id,email) VALUES (v_auth, v_prefix || '@example.invalid');
  INSERT INTO public."User" (id,"authUserId","organizationId","personId",email,"isActive")
  VALUES (v_prefix || '-account',v_auth,v_prefix,v_prefix || '-person',v_prefix || '@example.invalid',true);

  FOR v_scenario IN
    SELECT * FROM (VALUES
      ('open', 'PUBLISHED', 'PUBLISHED', NULL, NULL, NULL, NULL, NULL, NULL, true),
      ('future-publish', 'PUBLISHED', 'PUBLISHED', 1, NULL, NULL, NULL, NULL, NULL, false),
      ('reached-publish', 'PUBLISHED', 'PUBLISHED', -1, NULL, NULL, NULL, NULL, NULL, true),
      ('deadline', 'PUBLISHED', 'PUBLISHED', NULL, -1, NULL, NULL, NULL, NULL, false),
      ('paused', 'PAUSED', 'PUBLISHED', NULL, NULL, NULL, NULL, NULL, NULL, false),
      ('reserved', 'PUBLISHED', 'RESERVED', NULL, NULL, NULL, NULL, NULL, NULL, false),
      ('occupied', 'PUBLISHED', 'RENTED', NULL, NULL, NULL, 'ACTIVE', NULL, NULL, false),
      ('occupied-stale-listing', 'PUBLISHED', 'RENTED', NULL, NULL, 60, 'ACTIVE', NULL, NULL, false),
      ('inconsistent-unit', 'PUBLISHED', 'RENTED', NULL, NULL, 20, NULL, NULL, NULL, false),
      ('pending-termination', 'PUBLISHED', 'UPCOMING', NULL, NULL, 20, 'ACTIVE', NULL, 'REQUESTED', false),
      ('early-move-in', 'PUBLISHED', 'UPCOMING', NULL, NULL, 5, 'ACTIVE', NULL, 'CONFIRMED', false),
      ('last-contract-day', 'PUBLISHED', 'UPCOMING', NULL, NULL, 10, 'ACTIVE', NULL, 'CONFIRMED', false),
      ('confirmed-termination', 'PUBLISHED', 'UPCOMING', NULL, NULL, 11, 'ACTIVE', NULL, 'CONFIRMED', true),
      ('fixed-end', 'PUBLISHED', 'RENTED', NULL, NULL, 20, 'ACTIVE', 10, NULL, true),
      ('expired-contract', 'PUBLISHED', 'RENTED', NULL, NULL, 20, 'ACTIVE', -1, NULL, false),
      ('pending-signing', 'PUBLISHED', 'PUBLISHED', NULL, NULL, 20, 'SIGNED', 10, NULL, false)
    ) AS scenarios(name, listing_status, unit_status, publish_days, deadline_days, move_in_days,
      contract_status, contract_end_days, termination_status, expected_open)
  LOOP
    v_unit_id := v_prefix || '-unit-' || v_scenario.name;
    v_listing_id := v_prefix || '-listing-' || v_scenario.name;
    v_contract_id := v_prefix || '-contract-' || v_scenario.name;
    INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, status, address, city, rent, price)
    VALUES (v_unit_id, v_prefix, v_prefix || '-property', v_scenario.name, 'APARTMENT',
      v_scenario.unit_status::public."UnitStatus", 'Testgatan 1', 'Teststad', 5000, 1750000);
    INSERT INTO public."Listing" (id, "organizationId", "unitId", title, slug, description,
      category, status, "publishAt", "applicationDeadline", "moveInDate", rent, price)
    VALUES (v_listing_id, v_prefix, v_unit_id, 'Testannons', v_scenario.name, 'Testbeskrivning',
      'RENTAL', v_scenario.listing_status::public."ListingStatus",
      v_today + v_scenario.publish_days * interval '1 day',
      v_today + v_scenario.deadline_days * interval '1 day',
      v_today + v_scenario.move_in_days * interval '1 day',
      CASE WHEN v_scenario.name = 'reached-publish' THEN 5400 END,
      CASE WHEN v_scenario.name = 'reached-publish' THEN 1800000 END);

    IF v_scenario.contract_status IS NOT NULL THEN
      INSERT INTO public."Contract" (id, "organizationId", "unitId", "contractNumber", status, "startDate", "endDate", rent)
      VALUES (v_contract_id, v_prefix, v_unit_id, v_scenario.name, v_scenario.contract_status::public."ContractStatus",
        v_today - interval '60 days', v_today + v_scenario.contract_end_days * interval '1 day', 5000);
    END IF;
    IF v_scenario.termination_status IS NOT NULL THEN
      INSERT INTO public."Termination" ("organizationId", "contractId", "requestedByPersonId", status,
        "desiredMoveOutDate", "earliestEndDate", "effectiveEndDate")
      VALUES (v_prefix, v_contract_id, v_prefix || '-person', v_scenario.termination_status::public."TerminationStatus",
        v_today + interval '10 days', v_today + interval '10 days', v_today + interval '10 days');
    END IF;

    IF v_scenario.name = 'pending-termination'
       AND EXISTS (SELECT 1 FROM public.upcoming_unit_catalog WHERE id = v_unit_id) THEN
      RAISE EXCEPTION 'pending_termination_publicly_visible';
    END IF;
    IF v_scenario.name = 'confirmed-termination'
       AND NOT EXISTS (SELECT 1 FROM public.upcoming_unit_catalog WHERE id = v_unit_id) THEN
      RAISE EXCEPTION 'confirmed_termination_missing_from_upcoming_catalog';
    END IF;

    SELECT EXISTS (SELECT 1 FROM public.published_listing_catalog WHERE id = v_listing_id)
      INTO v_catalog_open;
    SET LOCAL ROLE service_role;
    IF (public.reconcile_listing_catalog_visibility(v_prefix, ARRAY[v_listing_id])->'listings'->0->>'isPublic')::boolean
      IS DISTINCT FROM v_scenario.expected_open THEN
      RAISE EXCEPTION 'integration visibility differs for %', v_scenario.name;
    END IF;
    IF (public.reconcile_listing_catalog_visibility(v_prefix || '-other', ARRAY[v_listing_id])->'listings'->0->>'exists')::boolean
      IS DISTINCT FROM false THEN
      RAISE EXCEPTION 'integration visibility escaped organization scope';
    END IF;
    RESET ROLE;
    BEGIN
      v_result := public.submit_rental_application(v_listing_id, v_prefix || '-person', '{}',
        v_listing_id, v_listing_id);
      v_submit_open := (v_result->>'status' = 'SUBMITTED') IS TRUE;
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM NOT IN ('listing_not_open', 'application_deadline_passed') THEN RAISE; END IF;
      v_submit_open := false;
    END;

    IF v_catalog_open <> v_scenario.expected_open OR v_submit_open <> v_scenario.expected_open THEN
      RAISE EXCEPTION '%: expected %, catalog %, submit %',
        v_scenario.name, v_scenario.expected_open, v_catalog_open, v_submit_open;
    END IF;

    IF NOT v_scenario.expected_open AND EXISTS (SELECT 1 FROM public."Application" WHERE "listingId" = v_listing_id) THEN
      RAISE EXCEPTION 'closed_listing_created_application: %', v_scenario.name;
    END IF;

    IF v_scenario.name = 'open' THEN
      SELECT rent, price INTO v_catalog_rent, v_catalog_price
      FROM public.published_listing_catalog WHERE id = v_listing_id;
      IF (v_catalog_rent, v_catalog_price) IS DISTINCT FROM (5000::numeric, 1750000::numeric) THEN
        RAISE EXCEPTION 'catalog did not fall back to the unit rent and price';
      END IF;
      UPDATE public."Unit" SET "availableFrom" = v_today + interval '10 days' WHERE id = v_unit_id;
      IF (SELECT "moveInDate"::date FROM public.published_listing_catalog WHERE id = v_listing_id)
        IS DISTINCT FROM (v_today + interval '10 days')::date THEN
        RAISE EXCEPTION 'catalog did not use the unit date when the listing had no date';
      END IF;
      UPDATE public."Listing" SET "moveInDate" = v_today + interval '5 days' WHERE id = v_listing_id;
      IF (SELECT "moveInDate"::date FROM public.published_listing_catalog WHERE id = v_listing_id)
        IS DISTINCT FROM (v_today + interval '10 days')::date THEN
        RAISE EXCEPTION 'catalog advertised a date earlier than the unit availability';
      END IF;
      UPDATE public."Listing" SET "moveInDate" = v_today + interval '20 days' WHERE id = v_listing_id;
      IF (SELECT "moveInDate"::date FROM public.published_listing_catalog WHERE id = v_listing_id)
        IS DISTINCT FROM (v_today + interval '20 days')::date THEN
        RAISE EXCEPTION 'catalog did not preserve the later listing date';
      END IF;
      UPDATE public."Unit" SET type = 'STUDENT' WHERE id = v_unit_id;
      SET LOCAL ROLE anon;
      IF (SELECT "studentHousing" FROM public.published_listing_catalog WHERE id = v_listing_id) IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'the student housing filter excludes a student unit';
      END IF;
      RESET ROLE;
      UPDATE public."Unit" SET type = 'SHORT_TERM' WHERE id = v_unit_id;
      SET LOCAL ROLE anon;
      IF (SELECT "shortTermAllowed" FROM public.published_listing_catalog WHERE id = v_listing_id) IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'the short-term filter excludes a short-term unit';
      END IF;
      RESET ROLE;
      UPDATE public."Unit" SET type = 'APARTMENT', "studentHousing" = true, "shortTermAllowed" = true WHERE id = v_unit_id;
      SET LOCAL ROLE anon;
      IF (SELECT ("studentHousing" AND "shortTermAllowed") FROM public.published_listing_catalog WHERE id = v_listing_id) IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'the catalog lost explicitly enabled housing flags';
      END IF;
      RESET ROLE;
      PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
      PERFORM set_config('request.jwt.claim.sub', v_auth::text, true);
      PERFORM set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',v_auth)::text, true);
      SET LOCAL ROLE authenticated;
      PERFORM public.set_favorite(v_listing_id,true);
      RESET ROLE;
      UPDATE public."Listing" SET status = 'PAUSED', title = 'Privat rubrik efter paus' WHERE id = v_listing_id;
      SET LOCAL ROLE authenticated;
      IF (SELECT "publicLabel" FROM public."Favorite" WHERE "listingId" = v_listing_id) IS DISTINCT FROM 'Testannons' THEN
        RAISE EXCEPTION 'a hidden favorite did not preserve the previous public label';
      END IF;
      RESET ROLE;
      PERFORM set_config('request.jwt.claim.role', 'service_role', true);
      PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

      IF public.submit_rental_application(v_listing_id, v_prefix || '-person', '{}',
          v_listing_id, v_listing_id) IS DISTINCT FROM v_result THEN
        RAISE EXCEPTION 'a previously successful application no longer replays after closing';
      END IF;
    ELSIF v_scenario.name = 'reached-publish' THEN
      SELECT rent, price INTO v_catalog_rent, v_catalog_price
      FROM public.published_listing_catalog WHERE id = v_listing_id;
      IF (v_catalog_rent, v_catalog_price) IS DISTINCT FROM (5400::numeric, 1800000::numeric) THEN
        RAISE EXCEPTION 'catalog did not honor the listing rent and price overrides';
      END IF;
    END IF;
  END LOOP;
END;
$test$;

ROLLBACK;
