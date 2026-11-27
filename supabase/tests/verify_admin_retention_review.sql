BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  other_org_id text := org_id || '-other';
  auth_id uuid := gen_random_uuid();
  user_id text := org_id || '-user';
  subscription_id text := org_id || '-retired';
  result jsonb;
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

  BEGIN
    DELETE FROM public."WebhookSubscription" WHERE id = subscription_id;
    RAISE EXCEPTION 'subscription_cascade_guard_missing';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
END
$test$;

ROLLBACK;
