BEGIN;

-- A deterministic audit failure must roll back the catalog insert.
ALTER TABLE public."AuditEvent" ADD CHECK ("entityType" <> 'property' OR "after"->>'name' <> 'Reject fixture');

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  actor_auth uuid := gen_random_uuid();
  actor_id text := org_id || '-actor';
  property jsonb;
  initial_request jsonb;
  replayed_request jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  INSERT INTO public."Organization" (id,name,"legalName") VALUES (org_id, 'Fixture', 'Fixture AB');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary")
  VALUES (org_id, 'Fixture', org_id, 'Fixture AB', true);
  INSERT INTO auth.users (id,email) VALUES (actor_auth, org_id || '@example.invalid');
  INSERT INTO public."User" (id,"authUserId","organizationId",email,"isActive")
  VALUES (actor_id, actor_auth, org_id, org_id || '@example.invalid', true);
  BEGIN
    PERFORM public.create_audited_admin_catalog_record(org_id, actor_id, 'property',
      '{"name":"Reject fixture","address":"Testgatan 1","city":"Teststad"}');
    RAISE EXCEPTION 'expected_audit_check_violation';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF EXISTS (SELECT 1 FROM public."Property" WHERE "organizationId" = org_id) THEN
    RAISE EXCEPTION 'catalog_row_survived_audit_failure';
  END IF;

  property := public.create_audited_admin_catalog_record(org_id, actor_id, 'property',
    '{"name":"Saved fixture","address":"Testgatan 1","city":"Teststad"}');
  IF NOT EXISTS (SELECT 1 FROM public."AuditEvent"
    WHERE "entityId" = property->>'id' AND "userId" = actor_id) THEN
    RAISE EXCEPTION 'catalog_creation_missing_audit';
  END IF;

  initial_request := public.create_api_maintenance_request(org_id, 'fixture-key-id', 'same-key',
    'payload-hash', '{"category":"Fixture","title":"Fixture request","description":"Fixture details"}');
  replayed_request := public.create_api_maintenance_request(org_id, 'fixture-key-id', 'same-key',
    'payload-hash', '{"category":"Fixture","title":"Fixture request","description":"Fixture details"}');
  IF initial_request->>'id' IS DISTINCT FROM replayed_request->>'id'
     OR replayed_request->>'replayed' IS DISTINCT FROM 'true'
     OR (SELECT count(*) FROM public."MaintenanceRequest" WHERE "organizationId" = org_id) <> 1 THEN
    RAISE EXCEPTION 'api_retry_duplicated_maintenance_request';
  END IF;
END
$test$;

ROLLBACK;
