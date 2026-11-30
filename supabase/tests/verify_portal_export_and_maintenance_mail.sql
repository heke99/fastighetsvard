BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  tenant_id text := gen_random_uuid()::text;
  other_id text := gen_random_uuid()::text;
  request_id text;
  exported jsonb;
  actor_id text := gen_random_uuid()::text;
  actor_auth uuid := gen_random_uuid();
  operation_id text := gen_random_uuid()::text;
  reply_count integer;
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
  SELECT org_id, tenant_id, 'Testmeddelande', 'Historik' FROM generate_series(1, 1205);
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

  INSERT INTO public."Invoice" ("organizationId","personId","invoiceNumber",status,"invoiceDate","dueDate","totalAmount","paidAmount",currency)
  SELECT org_id,tenant_id,'export-'||n,'SENT','2026-11-01','2026-12-01',100,0,'SEK' FROM generate_series(1,1205) n;
  INSERT INTO public."Invoice" ("organizationId","personId","invoiceNumber",status,"invoiceDate","dueDate","totalAmount","paidAmount",currency)
  VALUES(org_id,other_id,'other-export','SENT','2026-11-01','2026-12-01',100,0,'SEK');
  INSERT INTO public."Notification" ("organizationId","personId","eventType",title,body)
  SELECT org_id,tenant_id,'export_fixture','Export '||n,'Historik' FROM generate_series(1,1205) n;
  -- Existing export assertions run before the reply-specific regression.
  exported := public.portal_person_export(org_id, tenant_id);
  IF jsonb_array_length(exported->'messages') <> 1205
    OR jsonb_array_length(exported->'invoices') <> 1205
    OR jsonb_array_length(exported->'notifications') < 1205
    OR jsonb_array_length(exported->'maintenanceRequests'->0->'messages') <> 1
    OR exported->'maintenanceRequests'->0->'messages'->0->>'body' <> 'Delat'
  THEN
    RAISE EXCEPTION 'portal_export_scope_incorrect';
  END IF;
  INSERT INTO auth.users (id,email) VALUES (actor_auth,'reply-test@example.invalid');
  INSERT INTO public."User" (id,"authUserId","organizationId",email,"personId","isActive")
  VALUES (actor_id,actor_auth,org_id,'reply-test@example.invalid',tenant_id,true);
  PERFORM public.add_shared_maintenance_reply_once(org_id,request_id,actor_id,tenant_id,'Test','Första svar',operation_id);
  PERFORM public.add_shared_maintenance_reply_once(org_id,request_id,actor_id,tenant_id,'Test','Första svar',operation_id);
  SELECT count(*) INTO reply_count FROM public."MaintenanceComment" WHERE "requestId"=request_id AND body='Första svar';
  IF reply_count <> 1 THEN RAISE EXCEPTION 'reply_retry_duplicated'; END IF;
  BEGIN
    PERFORM public.add_shared_maintenance_reply_once(org_id,request_id,actor_id,tenant_id,'Test','Annat svar',operation_id);
    RAISE EXCEPTION 'changed_reply_payload_accepted';
  EXCEPTION WHEN others THEN
    IF SQLERRM NOT LIKE '%idempotency_key_reused_with_different_request%' THEN RAISE; END IF;
  END;
  PERFORM public.add_shared_maintenance_reply_once(org_id,request_id,actor_id,tenant_id,'Test','Första svar',gen_random_uuid()::text);
  IF (SELECT count(*) FROM public."MaintenanceComment" WHERE "requestId"=request_id AND body='Första svar') <> 2
  THEN RAISE EXCEPTION 'intentional_identical_reply_not_saved'; END IF;
END
$test$;

ROLLBACK;
