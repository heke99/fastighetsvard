BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  tenant_id text := gen_random_uuid()::text;
  other_id text := gen_random_uuid()::text;
  request_id text;
  exported jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  INSERT INTO public."Organization" (id, name, "legalName")
  VALUES (org_id, 'Test', 'Test AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (org_id, 'Test', org_id, 'Test AB', true);
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName", email)
  VALUES (tenant_id, org_id, 'Test', 'Hyresgäst', 'maint-test@example.invalid'),
    (other_id, org_id, 'Test', 'Annan', 'maint-other@example.invalid');
  INSERT INTO public."Message" ("organizationId", "recipientPersonId", subject, body)
  SELECT org_id, tenant_id, 'Testmeddelande', 'Historik' FROM generate_series(1, 505);
  INSERT INTO public."Message" ("organizationId", "recipientPersonId", subject, body)
  VALUES (org_id, other_id, 'Annat konto', 'Privat');

  request_id := public.create_maintenance_request(
    org_id, NULL, NULL, tenant_id, 'VVS', NULL, NULL, 'Läcka', 'Läcka i rör',
    'NORMAL', NULL, NULL, NULL, false, false, false, NULL
  )->>'id';
  IF (SELECT count(*) FROM public."OutboxEvent"
      WHERE "aggregateId" = request_id AND "status" = 'PENDING'
        AND "eventType" IN ('maintenance.mail.internal', 'maintenance.mail.receipt')) <> 2
  THEN
    RAISE EXCEPTION 'maintenance_mail_jobs_missing';
  END IF;

  INSERT INTO public."MaintenanceComment" ("requestId", "authorName", body, "isInternal")
  VALUES (request_id, 'Personal', 'Internt', true), (request_id, 'Förvaltningen', 'Delat', false);

  exported := public.portal_person_export(org_id, tenant_id);
  IF jsonb_array_length(exported->'messages') <> 505
    OR jsonb_array_length(exported->'maintenanceRequests'->0->'messages') <> 1
    OR exported->'maintenanceRequests'->0->'messages'->0->>'body' <> 'Delat'
  THEN
    RAISE EXCEPTION 'portal_export_scope_incorrect';
  END IF;
END
$test$;

ROLLBACK;
