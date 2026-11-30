BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  resolved jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  INSERT INTO public."Organization" (id, name, "legalName")
  VALUES (org_id, 'Import test', 'Import test AB');
  INSERT INTO public."Brand" (id, "organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (org_id || '-brand', org_id, 'Import test', org_id, 'Import test AB', true);
  INSERT INTO public."Property" (id, "organizationId", name, address, city)
  VALUES (org_id || '-property', org_id, 'Importobjekt', 'Testgatan 1', 'Teststad');
  INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, address, city)
  VALUES (org_id || '-unit', org_id, org_id || '-property', 'Test', 'APARTMENT', 'Testgatan 1', 'Teststad');
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName", email, "personalNumber")
  VALUES (org_id || '-a', org_id, 'Test', 'A', 'test-a@example.invalid', '19600101-0001'),
         (org_id || '-b', org_id, 'Test', 'B', 'test-b@example.invalid', '196001010002');

  resolved := public.resolve_tenant_import_identity(org_id, ' TEST-A@example.invalid ', '196001010001');
  IF resolved->>'id' IS DISTINCT FROM org_id || '-a' THEN
    RAISE EXCEPTION 'expected_normalized_identity_match';
  END IF;

  BEGIN
    PERFORM public.register_existing_tenant(
      org_id, org_id || '-unit', 'Test', 'Identity', 'test-a@example.invalid', '0700000000',
      '196001010002', NULL, NULL, NULL, 'TEST', LOCALTIMESTAMP, NULL,
      5000, NULL, 3, NULL, NULL, NULL, NULL, NULL
    );
    RAISE EXCEPTION 'expected_tenant_identity_conflict';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'tenant_identity_conflict' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.register_existing_tenant(
      org_id, org_id || '-unit', 'Test', 'Reverse', ' TEST-B@example.invalid ', '0700000002',
      '19600101-0001', NULL, NULL, NULL, 'REVERSE', LOCALTIMESTAMP, NULL,
      5000, NULL, 3, NULL, NULL, NULL, NULL, NULL
    );
    RAISE EXCEPTION 'expected_reverse_tenant_identity_conflict';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'tenant_identity_conflict' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT 1 FROM public."Contract" WHERE "organizationId" = org_id)
     OR EXISTS (SELECT 1 FROM public."Person" WHERE "organizationId" = org_id AND phone IS NOT NULL) THEN
    RAISE EXCEPTION 'tenant_conflict_wrote_data';
  END IF;
  PERFORM public.register_existing_tenant(
    org_id, org_id || '-unit', 'Test', 'A', 'test-a@example.invalid', '0700000000',
    '196001010001', NULL, NULL, NULL, 'PAST', (CURRENT_DATE - 30)::timestamp, (CURRENT_DATE - 5)::timestamp,
    5000, NULL, 3, NULL, NULL, NULL, NULL, NULL
  );
  PERFORM public.register_existing_tenant(
    org_id, org_id || '-unit', 'Test', 'B', 'test-b@example.invalid', '0700000001',
    '196001010002', NULL, NULL, NULL, 'FUTURE', (CURRENT_DATE + 5)::timestamp, (CURRENT_DATE + 30)::timestamp,
    5000, NULL, 3, NULL, NULL, NULL, NULL, NULL
  );
  IF EXISTS (SELECT 1 FROM public."Unit" WHERE id = org_id || '-unit' AND status = 'RENTED') THEN
    RAISE EXCEPTION 'historical_or_future_import_changed_current_unit_status';
  END IF;
  BEGIN
    PERFORM public.register_existing_tenant(
      org_id, org_id || '-unit', 'Test', 'A', 'test-a@example.invalid', '0700000000',
      '196001010001', NULL, NULL, NULL, 'OVERLAP', (CURRENT_DATE + 10)::timestamp, (CURRENT_DATE + 20)::timestamp,
      5000, NULL, 3, NULL, NULL, NULL, NULL, NULL
    );
    RAISE EXCEPTION 'expected_overlapping_import_rejected';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'unit_has_binding_contract' THEN RAISE; END IF;
  END;
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city)
  VALUES (org_id||'-third',org_id,org_id||'-property','Third','APARTMENT','Testgatan 3','Teststad');
  INSERT INTO public."ExternalReference" ("organizationId","externalSystem","entityType","externalId","personId")
  VALUES (org_id,'test','customer','existing-customer',org_id||'-a');
  BEGIN
    PERFORM public.register_existing_tenant(
      org_id,org_id||'-third','Test','B','test-b@example.invalid',NULL,'196001010002',
      NULL,NULL,NULL,'CONFLICT',CURRENT_DATE,NULL,5000,NULL,3,NULL,'test','existing-customer',NULL,NULL);
    RAISE EXCEPTION 'existing_customer_reassigned';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'external_customer_reference_conflict' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT 1 FROM public."Contract" WHERE "organizationId"=org_id AND "contractNumber"='CONFLICT')
     OR NOT EXISTS (SELECT 1 FROM public."ExternalReference" WHERE "organizationId"=org_id AND "externalId"='existing-customer' AND "personId"=org_id||'-a')
  THEN RAISE EXCEPTION 'conflicting_import_changed_data'; END IF;
END
$test$;

ROLLBACK;
