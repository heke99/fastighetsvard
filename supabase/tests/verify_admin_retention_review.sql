BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  other_org_id text := org_id || '-other';
  auth_id uuid := gen_random_uuid();
  user_id text := org_id || '-user';
  subscription_id text := org_id || '-retired';
  result jsonb;
  purge_key text;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  INSERT INTO public."Organization" (id, name, "legalName")
  VALUES (org_id, 'Gallring', 'Gallring AB'), (other_org_id, 'Annan', 'Annan AB');
  INSERT INTO public."Brand" (id, "organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (org_id || '-brand', org_id, 'Gallring', org_id, 'Gallring AB', true),
    (other_org_id || '-brand', other_org_id, 'Annan', other_org_id, 'Annan AB', true);
  INSERT INTO auth.users (id, email, raw_user_meta_data)
  VALUES (auth_id, 'retention-admin@example.test', '{"claim_mode":"staff_invitation"}');
  INSERT INTO public."User" (id, "authUserId", "organizationId", email, "isActive")
  VALUES (user_id, auth_id, org_id, 'retention-admin@example.test', true);
  INSERT INTO public."UserRole" ("userId", "roleId")
  SELECT user_id, id FROM public."Role" WHERE slug = 'superadmin' AND "isSystem" AND "organizationId" IS NULL;

  INSERT INTO public."Document" (
    id, "organizationId", type, title, "fileName", "mimeType", "sizeBytes",
    "storageKey", sha256, "retentionUntil", "archivedAt"
  )
  VALUES (org_id || '-due', org_id, 'CONTRACT', 'Privat', 'privat.pdf', 'application/pdf', 1,
    org_id || '/due', 'test', now() - interval '1 day', now()),
    (org_id || '-future', org_id, 'INVOICE', 'Privat', 'privat.pdf', 'application/pdf', 1,
    org_id || '/future', 'test', now() + interval '1 day', NULL),
    (org_id || '-none', org_id, 'OTHER', 'Privat', 'privat.pdf', 'application/pdf', 1,
    org_id || '/none', 'test', NULL, NULL),
    (org_id || '-outside', other_org_id, 'OTHER', 'Privat', 'privat.pdf', 'application/pdf', 1,
    other_org_id || '/due', 'test', now() - interval '1 day', NULL);

  result := public.list_document_retention_review(org_id, user_id, 0, 50);
  IF (result->>'total')::int <> 1
     OR result->'items'->0->>'id' IS DISTINCT FROM org_id || '-due'
     OR (result->'items'->0->>'archived') IS DISTINCT FROM 'true'
     OR (result->'items'->0) ?| ARRAY['storageKey', 'fileName', 'title', 'personId']
     OR (SELECT count(*) FROM public."Document" WHERE "organizationId" = org_id) <> 3 THEN
    RAISE EXCEPTION 'unexpected_retention_review_result: %', result;
  END IF;

  BEGIN
    PERFORM public.list_document_retention_review(other_org_id, user_id, 0, 50);
    RAISE EXCEPTION 'organization_guard_missing';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'permission_denied' THEN RAISE; END IF;
  END;

  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName")
  VALUES (org_id || '-person', org_id, 'Test', 'Gallring');
  INSERT INTO public."MaintenanceRequest" (id, "organizationId", "requestNumber", category, title, description, status)
  VALUES (org_id || '-request', org_id, 1, 'test', 'Test', 'Test', 'CLOSED');
  INSERT INTO public."Document" (id,"organizationId",type,title,"fileName","mimeType","sizeBytes","storageKey",sha256,
    "retentionUntil","storageBucket","personId","maintenanceRequestId")
  VALUES (org_id || '-purge',org_id,'OTHER','Test','test.png','image/png',1,
    org_id || '/' || org_id || '-person/' || org_id || '-request/file.png','test',
    now() - interval '1 day','maintenance-files',org_id || '-person',org_id || '-request');
  INSERT INTO public."Document" (id,"organizationId",type,title,"fileName","mimeType","sizeBytes","storageKey",sha256,"storageBucket","personId","maintenanceRequestId") VALUES (org_id||'-unassessed',org_id,'OTHER','Test','test.png','image/png',1,org_id||'/unassessed','test','maintenance-files',org_id||'-person',org_id||'-request');
  result := public.list_document_retention_review(org_id,user_id,0,50);
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(result->'items') AS item WHERE item->>'id'=org_id||'-unassessed' AND item->>'canPurge'='false') THEN RAISE EXCEPTION 'unassessed_attachment_missing_or_purgeable'; END IF;
  purge_key := public.purge_retained_maintenance_document(org_id,user_id,org_id || '-purge',false);
  IF purge_key IS NULL
    OR NOT EXISTS (SELECT 1 FROM public."Document" WHERE id=org_id || '-purge' AND "archivedAt" IS NOT NULL)
  THEN RAISE EXCEPTION 'could_not_prepare_purge'; END IF;
  BEGIN
    INSERT INTO storage.objects (id,bucket_id,name,metadata)
    VALUES (gen_random_uuid(),'maintenance-files',purge_key,'{}');
    BEGIN
      PERFORM public.purge_retained_maintenance_document(org_id,user_id,org_id || '-purge',true);
      RAISE EXCEPTION 'purge_finished_before_file_removal';
    EXCEPTION WHEN object_not_in_prerequisite_state THEN
      IF SQLERRM <> 'document_purge_not_ready' THEN RAISE; END IF;
    END;
    RAISE EXCEPTION 'remove_storage_fixture' USING ERRCODE = 'P9999';
  EXCEPTION WHEN SQLSTATE 'P9999' THEN NULL;
  END;
  PERFORM public.purge_retained_maintenance_document(org_id,user_id,org_id || '-purge',true);
  IF EXISTS (SELECT 1 FROM public."Document" WHERE id=org_id || '-purge') THEN
    RAISE EXCEPTION 'purge_did_not_remove_document';
  END IF;

  INSERT INTO public."WebhookSubscription" (id, "organizationId", url, secret, events)
  VALUES (subscription_id, org_id, 'https://example.invalid/webhook', 'test', ARRAY['listing.published']);
  INSERT INTO public."WebhookDelivery" ("organizationId", "subscriptionId", "eventId", "eventType", payload, status, "nextAttemptAt")
  VALUES (org_id, subscription_id, 'past-success', 'listing.published', '{}', 'DELIVERED', NULL),
    (org_id, subscription_id, 'past-failure', 'listing.published', '{}', 'DEAD_LETTER', NULL),
    (org_id, subscription_id, 'pending', 'listing.published', '{}', 'PENDING', now() - interval '1 minute');
  UPDATE public."WebhookSubscription"
  SET "isActive" = false, "retiredAt" = now()
  WHERE id = subscription_id;

  PERFORM public.enqueue_outbox_event(
    org_id, 'listing.published', 'listing', 'listing', NULL, '{}', org_id || '-retained'
  );
  PERFORM public.dispatch_outbox_webhooks(25);
  IF EXISTS (
       SELECT 1 FROM public.claim_webhook_deliveries(50) c
       JOIN public."WebhookDelivery" d ON d.id = c.id
       WHERE d."subscriptionId" = subscription_id
     )
     OR (SELECT count(*) FROM public."WebhookDelivery" WHERE "subscriptionId" = subscription_id) <> 3 THEN
    RAISE EXCEPTION 'retired_webhook_dispatched_or_history_lost';
  END IF;

  UPDATE public."WebhookDelivery" SET "lastAttemptAt" = CURRENT_DATE - 2, payload = '{"fixture":true}'
  WHERE "subscriptionId" = subscription_id;
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claim.sub', auth_id::text, true);
  IF public.purge_retired_webhook_payloads(CURRENT_DATE - 1) <> 2 THEN
    RAISE EXCEPTION 'webhook_purge_scope_incorrect';
  END IF;
  IF public.purge_retired_webhook_payloads(CURRENT_DATE - 1) <> 0 OR
    (SELECT count(*) FROM public."WebhookDelivery" WHERE "subscriptionId" = subscription_id
      AND "payloadPurgedAt" IS NOT NULL AND payload = '{}') <> 2 OR
    (SELECT count(*) FROM public."WebhookDelivery" WHERE "subscriptionId" = subscription_id) <> 3
  THEN RAISE EXCEPTION 'webhook_purge_not_idempotent'; END IF;

  BEGIN
    DELETE FROM public."WebhookSubscription" WHERE id = subscription_id;
    RAISE EXCEPTION 'subscription_cascade_guard_missing';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
END
$test$;

ROLLBACK;
