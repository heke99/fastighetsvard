BEGIN;

DO $test$
<<fixture>>
DECLARE
  org_id text := gen_random_uuid()::text;
  property_id text := org_id || '-property';
  unit_id text := org_id || '-unit';
  contract_id text := org_id || '-contract';
  listing_id text := org_id || '-listing';
  person_id text := org_id || '-tenant';
  tenant_auth uuid := gen_random_uuid();
  staff_auth uuid := gen_random_uuid();
  last_day date := (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date + 75;
  first_day date := last_day + 1;
  notice_id text;
  notice_version integer;
  receipt jsonb;
BEGIN
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (org_id, 'Test', 'Test AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (org_id, 'Test', org_id, 'Test AB', true);
  INSERT INTO public."Property" (id, "organizationId", name, address, city, "publiclyListed")
  VALUES (property_id, org_id, 'Test', 'Testgatan 1', 'Teststad', true);
  INSERT INTO auth.users (id, email)
  VALUES (tenant_auth, org_id || '-tenant@example.test'), (staff_auth, org_id || '-staff@example.test');
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName")
  VALUES (person_id, org_id, 'Syntetisk', 'Hyresgäst');
  INSERT INTO public."User" (id, "authUserId", "organizationId", "personId", email, "isActive")
  VALUES (org_id || '-tenant-user', tenant_auth, org_id, person_id, org_id || '-tenant@example.test', true),
    (org_id || '-staff', staff_auth, org_id, NULL, org_id || '-staff@example.test', true);
  INSERT INTO public."Role" (id, "organizationId", name, slug)
  VALUES (org_id || '-role', org_id, 'Move fixture', 'move-fixture');
  INSERT INTO public."RolePermission" ("roleId", permission)
  VALUES (org_id || '-role', 'contracts:update'), (org_id || '-role', 'listings:update');
  INSERT INTO public."UserRole" ("userId", "roleId") VALUES (org_id || '-staff', org_id || '-role');
  INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, status, address, city, rent, "availableFrom")
  VALUES (unit_id, org_id, property_id, '1', 'APARTMENT', 'RENTED', 'Testgatan 1', 'Teststad', 5000, NULL),
    (org_id || '-manual', org_id, property_id, '2', 'APARTMENT', 'UPCOMING', 'Testgatan 2', 'Teststad', 5000, last_day),
    (org_id || '-undated', org_id, property_id, '3', 'APARTMENT', 'UPCOMING', 'Testgatan 3', 'Teststad', 5000, NULL);
  INSERT INTO public."Contract" (id, "organizationId", "unitId", "contractNumber", status, "startDate", rent, "noticePeriodMonths")
  VALUES (contract_id, org_id, unit_id, 'TEST-1', 'ACTIVE', last_day - 180, 5000, 0);
  INSERT INTO public."ContractParty" ("contractId", "personId", role) VALUES (contract_id, person_id, 'TENANT');
  INSERT INTO public."Listing" (id, "organizationId", "unitId", title, slug, description, category, status, "moveInDate")
  VALUES (listing_id, org_id, unit_id, 'Testannons', listing_id, 'Syntetisk testannons', 'RENTAL', 'PUBLISHED', last_day);

  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claim.sub', tenant_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', tenant_auth)::text, true);
  SET LOCAL ROLE authenticated;
  receipt := public.request_contract_termination(contract_id, person_id, last_day, 'Syntetisk uppsägning',
    false, NULL, gen_random_uuid()::text, repeat('a', 64));
  IF receipt->>'status' IS DISTINCT FROM 'REQUESTED' THEN RAISE EXCEPTION 'expected pending notice'; END IF;
  notice_id := receipt->>'terminationId';
  RESET ROLE;
  SELECT version INTO STRICT notice_version FROM public."Termination" WHERE id = notice_id;
  SET LOCAL ROLE anon;
  IF EXISTS (SELECT 1 FROM public.upcoming_unit_catalog WHERE id = unit_id)
    OR EXISTS (SELECT 1 FROM public.published_listing_catalog WHERE id = listing_id) THEN
    RAISE EXCEPTION 'the pending notice opened the unit early';
  END IF;
  RESET ROLE;

  PERFORM set_config('request.jwt.claim.sub', staff_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', staff_auth)::text, true);
  SET LOCAL ROLE authenticated;
  IF public.run_admin_move_workflow('confirm_termination', notice_id, notice_version, '{}')->>'status' IS DISTINCT FROM 'CONFIRMED' THEN
    RAISE EXCEPTION 'the standard staff confirmation did not succeed';
  END IF;
  RESET ROLE;
  SET LOCAL ROLE anon;
  IF (SELECT "availableFrom" FROM public.upcoming_unit_catalog WHERE id = unit_id) IS DISTINCT FROM first_day::timestamp
    OR (SELECT "moveInDate" FROM public.published_listing_catalog WHERE id = listing_id) IS DISTINCT FROM first_day::timestamp
    OR (SELECT "availableFrom" FROM public.upcoming_unit_catalog WHERE id = org_id || '-manual') IS DISTINCT FROM last_day::timestamp
    OR NOT EXISTS (SELECT 1 FROM public.upcoming_unit_catalog WHERE id = org_id || '-undated' AND "availableFrom" IS NULL) THEN
    RAISE EXCEPTION 'contract handover, explicit date or free-text date regressed in a public catalog';
  END IF;
  RESET ROLE;
  IF (SELECT "effectiveEndDate" FROM public."Termination" WHERE id = notice_id) IS DISTINCT FROM last_day::timestamp
    OR (SELECT "availableFrom" FROM public."Unit" WHERE id = unit_id) IS DISTINCT FROM last_day::timestamp THEN
    RAISE EXCEPTION 'the underlying notice date or old planning value was rewritten';
  END IF;

  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  SET LOCAL ROLE service_role;
  IF (SELECT occupancy_status FROM public.rental_occupancy_units(org_id,
      (last_day + time '12:00') AT TIME ZONE 'Europe/Stockholm') WHERE rental_occupancy_units.unit_id = fixture.unit_id)
    IS DISTINCT FROM 'OCCUPIED' OR (SELECT occupancy_status FROM public.rental_occupancy_units(org_id,
      (first_day + time '12:00') AT TIME ZONE 'Europe/Stockholm') WHERE rental_occupancy_units.unit_id = fixture.unit_id)
    IS DISTINCT FROM 'VACANT' THEN RAISE EXCEPTION 'published arrival does not follow inclusive contractual occupancy'; END IF;
  RESET ROLE;

  UPDATE public."Unit" SET "availableFrom" = first_day + 2 WHERE id = unit_id;
  SET LOCAL ROLE anon;
  IF (SELECT "availableFrom" FROM public.upcoming_unit_catalog WHERE id = unit_id) IS DISTINCT FROM (first_day + 2)::timestamp
    OR (SELECT "moveInDate" FROM public.published_listing_catalog WHERE id = listing_id) IS DISTINCT FROM (first_day + 2)::timestamp THEN
    RAISE EXCEPTION 'a later operational handover date was moved earlier by a notice';
  END IF;
  RESET ROLE;
END;
$test$;

ROLLBACK;
