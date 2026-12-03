BEGIN;

DO $test$
DECLARE
  v_org text := gen_random_uuid()::text;
  v_other_org text := gen_random_uuid()::text;
  v_admin_auth uuid := gen_random_uuid();
  v_owner_auth uuid := gen_random_uuid();
  v_org_admin_role text;
  v_owner_role text;
  v_version timestamp;
  v_second_version timestamp;
  v_found text[];
BEGIN
  SELECT id INTO STRICT v_org_admin_role FROM public."Role" WHERE slug = 'org-admin' AND "organizationId" IS NULL;
  SELECT id INTO STRICT v_owner_role FROM public."Role" WHERE slug = 'property-owner' AND "organizationId" IS NULL;
  INSERT INTO public."Organization" (id, name, "legalName")
  VALUES (v_org, 'Test', 'Test AB'), (v_other_org, 'Annan testorganisation', 'Annan AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (v_org, 'Test', v_org, 'Test AB', true), (v_other_org, 'Annan', v_other_org, 'Annan AB', true);
  INSERT INTO public."Property" (id, "organizationId", name, address, city)
  VALUES (v_org || '-a', v_org, 'A', 'Testgatan 1', 'Teststad'),
    (v_org || '-b', v_org, 'B', 'Testgatan 2', 'Teststad'),
    (v_other_org || '-a', v_other_org, 'Annan fastighet', 'Testgatan 3', 'Teststad');
  INSERT INTO auth.users (id, email)
  VALUES (v_admin_auth, v_admin_auth || '@example.test'), (v_owner_auth, v_owner_auth || '@example.test');
  INSERT INTO public."User" (id, "authUserId", "organizationId", email, "isActive")
  VALUES (v_org || '-admin', v_admin_auth, v_org, v_admin_auth || '@example.test', true),
    (v_org || '-owner', v_owner_auth, v_org, v_owner_auth || '@example.test', true);
  INSERT INTO public."UserRole" ("userId", "roleId", "propertyId")
  VALUES (v_org || '-admin', v_org_admin_role, NULL), (v_org || '-owner', v_owner_role, v_org || '-a');

  INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, address, city, rent, status)
  VALUES (v_org || '-unit-1', v_org, v_org || '-a', '1', 'APARTMENT', 'Testgatan 1', 'Teststad', 5000, 'NOT_PUBLISHED'),
    (v_org || '-unit-2', v_org, v_org || '-b', '2', 'OFFICE', 'Testgatan 2', 'Teststad', 5000, 'APPLICATION_OPEN'),
    (v_org || '-unit-3', v_org, v_org || '-a', '3', 'APARTMENT', 'Testgatan 1', 'Teststad', 5000, 'PUBLISHED'),
    (v_org || '-unit-4', v_org, v_org || '-a', '4', 'APARTMENT', 'Testgatan 1', 'Teststad', 5000, 'PUBLISHED'),
    (v_org || '-unit-5', v_org, v_org || '-a', '5', 'APARTMENT', 'Testgatan 1', 'Teststad', 5000, 'PUBLISHED'),
    (v_other_org || '-unit-1', v_other_org, v_other_org || '-a', '1', 'APARTMENT', 'Testgatan 3', 'Teststad', 5000, 'PUBLISHED');
  INSERT INTO public."Listing" (id, "organizationId", "unitId", title, slug, description, category, status, "publishAt", "applicationDeadline")
  VALUES (v_org || '-listing-1', v_org, v_org || '-unit-1', 'Test 1', v_org || '-listing-1', 'Test', 'RENTAL', 'DRAFT', NULL, NULL),
    (v_org || '-listing-2', v_org, v_org || '-unit-1', 'Test 2', v_org || '-listing-2', 'Test', 'RENTAL', 'DRAFT', NULL, NULL),
    (v_org || '-listing-3', v_org, v_org || '-unit-2', 'Test 3', v_org || '-listing-3', 'Test', 'COMMERCIAL', 'PUBLISHED', NULL, NULL),
    (v_org || '-listing-4', v_org, v_org || '-unit-3', 'Test 4', v_org || '-listing-4', 'Test', 'RENTAL', 'PUBLISHED', CURRENT_TIMESTAMP + interval '1 day', NULL),
    (v_org || '-listing-5', v_org, v_org || '-unit-4', 'Test 5', v_org || '-listing-5', 'Test', 'RENTAL', 'PUBLISHED', NULL, CURRENT_TIMESTAMP - interval '1 day'),
    (v_org || '-listing-6', v_org, v_org || '-unit-5', 'Test 6', v_org || '-listing-6', 'Test', 'RENTAL', 'PUBLISHED', NULL, NULL),
    (v_other_org || '-listing-1', v_other_org, v_other_org || '-unit-1', 'Annan', v_other_org || '-listing-1', 'Test', 'RENTAL', 'PUBLISHED', NULL, NULL);
  INSERT INTO public."Reservation" ("organizationId", "unitId", "listingId")
  VALUES (v_org, v_org || '-unit-5', v_org || '-listing-6');
  SELECT "updatedAt" INTO STRICT v_version FROM public."Listing" WHERE id = v_org || '-listing-1';
  SELECT "updatedAt" INTO STRICT v_second_version FROM public."Listing" WHERE id = v_org || '-listing-2';

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', v_admin_auth)::text, true);
  PERFORM public.change_listing_status_versioned(v_org || '-listing-1', 'DRAFT', 'PUBLISHED', v_version);
  PERFORM public.change_listing_status_versioned(v_org || '-listing-2', 'DRAFT', 'PUBLISHED', v_second_version);

  SELECT array_agg(id ORDER BY id) INTO v_found FROM public.admin_units_open_for_application;
  IF v_found IS DISTINCT FROM ARRAY[v_org || '-unit-1', v_org || '-unit-2'] THEN
    RAISE EXCEPTION 'expected each actually open unit once, with organization scope; found %', v_found;
  END IF;
  IF (SELECT count(*) FROM public.admin_units_open_for_application WHERE "propertyId" = v_org || '-a') <> 1
    OR EXISTS (SELECT 1 FROM public.admin_units_open_for_application WHERE "propertyId" = v_other_org || '-a') THEN
    RAISE EXCEPTION 'the worklist property filter did not limit the result';
  END IF;

  SELECT "updatedAt" INTO STRICT v_version FROM public."Listing" WHERE id = v_org || '-listing-1';
  PERFORM public.change_listing_status_versioned(v_org || '-listing-1', 'PUBLISHED', 'UNPUBLISHED', v_version);
  IF NOT EXISTS (SELECT 1 FROM public.admin_units_open_for_application WHERE id = v_org || '-unit-1') THEN
    RAISE EXCEPTION 'closing one listing removed a unit still open through another listing';
  END IF;
  SELECT "updatedAt" INTO STRICT v_second_version FROM public."Listing" WHERE id = v_org || '-listing-2';
  PERFORM public.change_listing_status_versioned(v_org || '-listing-2', 'PUBLISHED', 'UNPUBLISHED', v_second_version);
  IF EXISTS (SELECT 1 FROM public.admin_units_open_for_application WHERE id = v_org || '-unit-1')
    OR (SELECT status FROM public."Unit" WHERE id = v_org || '-unit-1') IS DISTINCT FROM 'PUBLISHED' THEN
    RAISE EXCEPTION 'last unpublication should remove the unit from the worklist without rewriting its status';
  END IF;

  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', v_owner_auth)::text, true);
  IF EXISTS (SELECT 1 FROM public.admin_units_open_for_application) THEN
    RAISE EXCEPTION 'a listing-only property scope obtained access to Unit administration';
  END IF;
  RESET ROLE;
  IF has_table_privilege('anon', 'public.admin_units_open_for_application', 'SELECT') THEN
    RAISE EXCEPTION 'anonymous callers can read the admin relation';
  END IF;
END
$test$;

ROLLBACK;
