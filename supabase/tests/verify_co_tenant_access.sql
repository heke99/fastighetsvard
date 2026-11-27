BEGIN;

DO $test$
DECLARE
  prefix text := gen_random_uuid()::text;
  actor_auth uuid := gen_random_uuid();
BEGIN
  INSERT INTO public."Organization" (id, name, "legalName")
  VALUES (prefix, 'Co-tenant test', 'Co-tenant test AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (prefix, 'Co-tenant test', prefix, 'Co-tenant test AB', true);
  INSERT INTO public."Property" (id, "organizationId", name, address, city)
  VALUES (prefix || '-property', prefix, 'Test', 'Testgatan 1', 'Teststad');
  INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, address, city)
  VALUES (prefix || '-unit', prefix, prefix || '-property', '1', 'APARTMENT', 'Testgatan 1', 'Teststad');
  INSERT INTO auth.users (id, email) VALUES (actor_auth, prefix || '@example.invalid');
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName")
  VALUES (prefix || '-person', prefix, 'Test', 'Medhyresgäst');
  INSERT INTO public."User" (id, "authUserId", "organizationId", "personId", email, "isActive")
  VALUES (prefix || '-user', actor_auth, prefix, prefix || '-person', prefix || '@example.invalid', true);
  INSERT INTO public."Contract" (id, "organizationId", "unitId", "contractNumber", status, "startDate", rent)
  VALUES (prefix || '-contract', prefix, prefix || '-unit', 'TEST', 'ACTIVE', CURRENT_DATE - 30, 5000);
  INSERT INTO public."ContractParty" ("contractId", "personId", role)
  VALUES (prefix || '-contract', prefix || '-person', 'CO_TENANT');

  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claim.sub', actor_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', actor_auth)::text, true);
  IF NOT EXISTS (SELECT 1 FROM public.current_active_tenancy_summary())
     OR EXISTS (SELECT 1 FROM public."PersonRole" WHERE "personId" = prefix || '-person' AND role = 'TENANT') THEN
    RAISE EXCEPTION 'co_tenant_requires_incorrect_person_role';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.current_person_contract_catalog() WHERE payload->>'isCurrentTenancy' = 'true') THEN
    RAISE EXCEPTION 'co_tenant_contract_period_missing';
  END IF;
  UPDATE public."Contract" SET "endDate" = CURRENT_DATE - 1 WHERE id = prefix || '-contract';
  IF EXISTS (SELECT 1 FROM public.current_active_tenancy_summary())
     OR EXISTS (SELECT 1 FROM public.current_person_contract_catalog() WHERE payload->>'isCurrentTenancy' = 'true') THEN
    RAISE EXCEPTION 'expired_co_tenancy_remains_active';
  END IF;
END
$test$;

ROLLBACK;
