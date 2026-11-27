BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  app_job text;
  contract_job text;
  listing_job text;
  result record;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

  INSERT INTO public."Organization" (id, name, "legalName")
  VALUES (org_id, 'Outbox test', 'Outbox test AB'),
         (org_id || '-other', 'Other test', 'Other test AB');
  INSERT INTO public."WebhookSubscription" (id, "organizationId", url, secret, events, "isActive")
  VALUES (org_id || '-active', org_id, 'https://example.invalid/events', 'test',
          ARRAY['application.submitted', 'contract.activated', 'listing.published'], true),
         (org_id || '-other-sub', org_id || '-other', 'https://example.invalid/events', 'test',
          ARRAY['application.submitted'], true),
         (org_id || '-inactive', org_id, 'https://example.invalid/events', 'test',
          ARRAY['application.submitted'], false);
  app_job := public.enqueue_outbox_event(
    org_id, 'application.submitted', 'application', 'app', 'person',
    '{"applicationId":"app"}', org_id || '-app'
  );
  contract_job := public.enqueue_outbox_event(
    org_id, 'contract.activated', 'contract', 'contract', NULL,
    '{"contractId":"contract"}', org_id || '-contract'
  );
  listing_job := public.enqueue_outbox_event(
    org_id, 'listing.published', 'listing', 'listing', NULL,
    '{"listingId":"listing"}', org_id || '-listing'
  );
  PERFORM public.enqueue_outbox_event(
    org_id, 'offer.accepted', 'offer', 'offer', 'person', '{}', org_id || '-offer'
  );
  PERFORM public.enqueue_outbox_event(
    org_id, 'application.submitted', 'application', 'history', 'person', '{}', org_id || '-history'
  );
  UPDATE public."OutboxEvent"
  SET "webhookEligible" = false WHERE "idempotencyKey" = org_id || '-history';
  UPDATE public."OutboxEvent"
  SET "status" = 'PROCESSING', "claimedBy" = 'stopped-worker',
      "leaseExpiresAt" = CURRENT_TIMESTAMP - interval '1 second'
  WHERE id = contract_job;

  SELECT * INTO result FROM public.dispatch_outbox_webhooks(25);
  IF result.processed <> 3 OR result.deliveries <> 3 OR result.failed <> 0 THEN
    RAISE EXCEPTION 'unexpected_dispatch_counts: %', row_to_json(result);
  END IF;
  IF (SELECT count(*) FROM public."WebhookDelivery"
      WHERE "organizationId" = org_id AND "subscriptionId" = org_id || '-active') <> 3
     OR EXISTS (SELECT 1 FROM public."WebhookDelivery" WHERE "subscriptionId" IN (org_id || '-inactive', org_id || '-other-sub'))
     OR EXISTS (SELECT 1 FROM public."WebhookDelivery" WHERE "eventId" = 'evt_' || app_job AND "payload" ? 'recipient')
     OR (SELECT count(*) FROM public."OutboxEvent"
         WHERE id IN (app_job, contract_job, listing_job)
           AND "status" = 'COMPLETED' AND "claimedBy" IS NULL) <> 3 THEN
    RAISE EXCEPTION 'unexpected_dispatch_data';
  END IF;

  SELECT * INTO result FROM public.dispatch_outbox_webhooks(25);
  IF result.processed <> 0 OR result.deliveries <> 0 OR result.failed <> 0 THEN
    RAISE EXCEPTION 'outbox_fanout_replayed: %', row_to_json(result);
  END IF;
END
$test$;

ROLLBACK;
