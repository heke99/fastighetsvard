BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  person_id text := gen_random_uuid()::text;
  property_id text := gen_random_uuid()::text;
  unit_id text := gen_random_uuid()::text;
  contract_id text := gen_random_uuid()::text;
  operation_id uuid := gen_random_uuid();
  payload jsonb := jsonb_build_object(
    'propertyId', property_id, 'category', 'VVS', 'title', 'Trasigt rör',
    'description', 'Det droppar från röret.'
  );
  first_receipt jsonb;
  retry_receipt jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  INSERT INTO public."Organization" (id, name, "legalName")
  VALUES (org_id, 'Maintenance test', 'Maintenance test AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (org_id, 'Maintenance test', org_id, 'Maintenance test AB', true);
  INSERT INTO public."Property" (id, "organizationId", name, address, city)
  VALUES (property_id, org_id, 'Testfastighet', 'Testgatan 1', 'Teststad');
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName")
  VALUES (person_id, org_id, 'Test', 'Person');

  INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, address, city)
  VALUES (unit_id, org_id, property_id, 'TEST', 'APARTMENT', 'Testgatan 1', 'Teststad');
  INSERT INTO public."Contract" (id, "organizationId", "unitId", "contractNumber", status, "startDate", "endDate", rent)
  VALUES (contract_id, org_id, unit_id, 'TEST', 'ACTIVE', CURRENT_DATE + 10, CURRENT_DATE + 20, 5000);
  INSERT INTO public."ContractParty" ("contractId", "personId", role) VALUES (contract_id, person_id, 'TENANT');

  BEGIN
    PERFORM public.create_portal_maintenance_request(org_id, person_id, operation_id, payload);
    RAISE EXCEPTION 'future_contract_granted_maintenance';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'maintenance_no_current_tenancy' THEN RAISE; END IF;
  END;
  UPDATE public."Contract" SET "startDate" = CURRENT_DATE - 10 WHERE id = contract_id;

  INSERT INTO public."WebhookSubscription"(id,"organizationId",url,secret,events)
    VALUES(org_id,org_id,'https://example.test/webhooks','synthetic',ARRAY['maintenance_request.created']);
  EXECUTE 'SET LOCAL ROLE service_role';
  first_receipt := public.create_portal_maintenance_request(org_id, person_id, operation_id, payload,true);
  retry_receipt := public.create_portal_maintenance_request(org_id, person_id, operation_id, payload,true);
  EXECUTE 'RESET ROLE';
  IF retry_receipt IS DISTINCT FROM first_receipt || '{"replayed":true}'::jsonb
    OR (SELECT count(*) FROM public."MaintenanceRequest" WHERE "organizationId" = org_id) <> 1
    OR (SELECT count(*) FROM public."WebhookDelivery" WHERE "organizationId"=org_id AND "eventType"='maintenance_request.created') <> 1
    OR (SELECT count(*) FROM public."Notification" WHERE "organizationId" = org_id) <> 1 THEN
    RAISE EXCEPTION 'maintenance_retry_not_idempotent';
  END IF;

  UPDATE public."Contract" SET "endDate" = CURRENT_DATE - 1 WHERE id = contract_id;
  BEGIN
    PERFORM public.create_portal_maintenance_request(org_id, person_id, gen_random_uuid(), payload);
    RAISE EXCEPTION 'expired_contract_granted_maintenance';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'maintenance_no_current_tenancy' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.create_portal_maintenance_request(
      org_id, person_id, operation_id, payload || '{"title":"Annat ärende"}'::jsonb
    );
    RAISE EXCEPTION 'expected_maintenance_operation_conflict';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'maintenance_operation_conflict' THEN RAISE; END IF;
  END;
END
$test$;

ROLLBACK;
