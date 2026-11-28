BEGIN;

-- Reproduce the exact class of fresh-install failure that GET /admin exposed:
-- a service JWT may execute definer RPCs while ordinary table reads still fail.
DO $$
DECLARE
  relation_name text;
  command_grant record;
BEGIN
  FOREACH relation_name IN ARRAY ARRAY[
    'ApiKey','Application','ApplicationMember','ApplicationSnapshot','ApplicationStatusEvent',
    'AuditEvent','Building','Contract','ContractParty','ContractVersion','ContractStatusEvent','ContractSignature',
    'Document','EvidenceReport','ExternalReference','Favorite','ImportJob','InboundWebhookEvent',
    'Inspection','IntegrationConnection','IntegrationSyncJob','Invitation','Invoice','InvoiceLine',
    'InvoiceStatusEvent','Listing','MaintenanceComment','MaintenanceRequest',
    'MaintenanceStatusEvent','Message','MoveInCase','MoveOutCase','Note','Notification','Offer',
    'Organization','OutboxEvent','Payment','PaymentAllocation','Person','PersonRole','Property',
    'Reservation','Role','RolePermission','SavedSearch','SigningSession','Supplier','SyncReviewItem',
    'Termination','Unit','UnitMedia','User','UserRole','Viewing','ViewingAttendee',
    'WebhookDelivery','WebhookSubscription','WorkOrder'
  ] LOOP
    IF NOT has_table_privilege('service_role', format('public.%I', relation_name), 'SELECT') THEN
      RAISE EXCEPTION 'server repository SELECT missing: %', relation_name;
    END IF;
    IF has_table_privilege('anon', format('public.%I', relation_name), 'SELECT') THEN
      RAISE EXCEPTION 'raw application table exposed to anon: %', relation_name;
    END IF;
  END LOOP;
  -- Staging registers a cleanup intent without reading it. Cleanup reads and
  -- acknowledgements require the atomic definer RPCs, including during rollout.
  IF NOT has_table_privilege('service_role','public."ListingMediaDeletion"','INSERT') OR
     has_table_privilege('service_role','public."ListingMediaDeletion"','SELECT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'media_cleanup_queue_is_not_rpc_only';
  END IF;
  FOR command_grant IN SELECT * FROM (VALUES
    ('AuditEvent','INSERT'),('OutboxEvent','INSERT'),('OutboxEvent','UPDATE'),
    ('Unit','UPDATE'),('Unit','DELETE'),('Property','UPDATE'),('Property','DELETE'),
    ('Listing','UPDATE'),('Listing','DELETE'),('UnitMedia','INSERT'),('UnitMedia','UPDATE'),('UnitMedia','DELETE'),
    ('Document','INSERT'),('Note','INSERT'),('Note','UPDATE'),('ApiKey','INSERT'),('ApiKey','UPDATE'),
    ('WebhookSubscription','INSERT'),('WebhookSubscription','UPDATE'),('WebhookDelivery','INSERT'),('WebhookDelivery','UPDATE'),
    ('InboundWebhookEvent','INSERT'),('InboundWebhookEvent','UPDATE'),('ImportJob','INSERT'),('ImportJob','UPDATE'),
    ('ExternalReference','INSERT'),('ExternalReference','UPDATE'),('IntegrationConnection','INSERT'),('IntegrationConnection','UPDATE'),
    ('IntegrationSyncJob','INSERT'),('IntegrationSyncJob','UPDATE'),('SyncReviewItem','UPDATE'),('Person','UPDATE'),
    ('Application','UPDATE'),('Contract','UPDATE'),('Offer','UPDATE'),('Reservation','UPDATE'),('SigningSession','UPDATE'),
    ('ContractStatusEvent','INSERT'),('ApplicationStatusEvent','INSERT')
  ) AS required_grants(relation_name, privilege)
  LOOP
    IF NOT has_table_privilege('service_role', format('public.%I', command_grant.relation_name), command_grant.privilege) THEN
      RAISE EXCEPTION 'server repository % missing: %', command_grant.privilege, command_grant.relation_name;
    END IF;
  END LOOP;
  IF has_table_privilege('authenticated', 'public."ApiKey"', 'SELECT') OR
     has_table_privilege('authenticated', 'public."RolePermission"', 'INSERT') OR
     has_table_privilege('authenticated', 'public."Property"', 'DELETE') THEN
    RAISE EXCEPTION 'server read repair expanded browser privileges';
  END IF;
END;
$$;

-- Fixtures are created by the migration/test owner, then the actual commands
-- execute as service_role. A claim string without SET ROLE would miss the bug.
DO $$
DECLARE
  org_id text := gen_random_uuid()::text;
  actor_auth uuid := gen_random_uuid();
BEGIN
  PERFORM set_config('test.repository_org', org_id, true);
  INSERT INTO public."Organization" (id,name,"legalName") VALUES (org_id,'Grant fixture','Grant fixture AB');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary")
  VALUES (org_id,'Grant fixture',org_id,'Grant fixture AB',true);
  INSERT INTO auth.users (id,email) VALUES (actor_auth,org_id || '@example.invalid');
  INSERT INTO public."User" (id,"authUserId","organizationId",email)
  VALUES (org_id || '-actor',actor_auth,org_id,org_id || '@example.invalid');
  INSERT INTO public."Property" (id,"organizationId",name,address,city)
  VALUES (org_id || '-property',org_id,'Before','Testgatan','Teststad');
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city)
  VALUES (org_id || '-unit',org_id,org_id || '-property','1','APARTMENT','Testgatan','Teststad');
  INSERT INTO public."Listing" (id,"organizationId","unitId",title,slug,description,category)
  VALUES (org_id || '-listing',org_id,org_id || '-unit','Before',org_id,'Before','RENTAL');
END;
$$;

SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claim.role','service_role',true);
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);
SELECT id, name FROM public."Property" ORDER BY id LIMIT 1;
SELECT u.id, p.name, l.id AS listing_id
FROM public."Unit" u
JOIN public."Property" p ON p.id = u."propertyId" AND p."organizationId" = u."organizationId"
LEFT JOIN public."Listing" l ON l."unitId" = u.id AND l."organizationId" = u."organizationId"
LIMIT 1;
SELECT id, title FROM public."MaintenanceRequest" LIMIT 1;
SELECT id, "contractNumber" FROM public."Contract" LIMIT 1;
SELECT id, "invoiceNumber" FROM public."Invoice" LIMIT 1;
SELECT id, "orderNumber" FROM public."WorkOrder" LIMIT 1;

DO $$
BEGIN
  INSERT INTO public."ListingMediaDeletion"("storageKey","notBefore")
    VALUES ('grant-fixture/'||gen_random_uuid()::text,clock_timestamp()+interval '1 hour');
  BEGIN
    PERFORM 1 FROM public."ListingMediaDeletion" LIMIT 1;
    RAISE EXCEPTION 'legacy_cleanup_worker_can_read_stages';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;

DO $$
DECLARE
  org_id text := current_setting('test.repository_org');
  original_version timestamp;
  audit_id text;
  event_id text;
  media_updated boolean;
BEGIN
  SELECT "updatedAt" INTO original_version FROM public."Property" WHERE id=org_id || '-property';
  IF NOT public.edit_listing_record(org_id,org_id || '-actor','property',org_id || '-property',
      jsonb_build_object('expectedUpdatedAt',original_version,'name','After','address','Testgatan','city','Teststad','publiclyListed',false)) THEN
    RAISE EXCEPTION 'service_property_edit_failed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."Property" WHERE id=org_id || '-property' AND name='After') OR
     NOT EXISTS (SELECT 1 FROM public."AuditEvent" WHERE "entityId"=org_id || '-property' AND "userId"=org_id || '-actor') THEN
    RAISE EXCEPTION 'service_property_edit_or_audit_missing';
  END IF;
  PERFORM public.append_listing_media(org_id,org_id || '-unit',org_id || '-media1','IMAGE',org_id || '/first.jpg');
  PERFORM public.append_listing_media(org_id,org_id || '-unit',org_id || '-media2','IMAGE',org_id || '/second.jpg');
  media_updated := public.set_listing_media_cover(org_id,org_id || '-unit',org_id || '-media2');
  IF NOT media_updated OR
     NOT EXISTS (SELECT 1 FROM public."UnitMedia" WHERE id=org_id || '-media2' AND "sortOrder"=0) THEN
    RAISE EXCEPTION 'service_media_order_failed';
  END IF;
  UPDATE public."UnitMedia" SET caption='Accessible caption' WHERE id=org_id || '-media2';
  audit_id := public.write_audit_event(org_id,'grant_test','property',org_id || '-property');
  event_id := public.enqueue_outbox_event(org_id,'grant.test','property',org_id || '-property',NULL,'{}',org_id || '-event');
  IF NOT EXISTS (SELECT 1 FROM public."AuditEvent" WHERE id=audit_id) OR
     NOT EXISTS (SELECT 1 FROM public."OutboxEvent" WHERE id=event_id) THEN
    RAISE EXCEPTION 'service_invoker_side_effect_missing';
  END IF;
  DELETE FROM public."UnitMedia" WHERE "unitId"=org_id || '-unit';
  DELETE FROM public."Listing" WHERE id=org_id || '-listing';
  DELETE FROM public."Unit" WHERE id=org_id || '-unit';
  DELETE FROM public."Property" WHERE id=org_id || '-property';
END;
$$;
RESET ROLE;

ROLLBACK;
