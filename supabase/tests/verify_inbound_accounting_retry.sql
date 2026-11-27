BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  event_row_id text := gen_random_uuid()::text;
  first_claim record;
  next_claim record;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  INSERT INTO public."Organization" (id, name, "legalName")
  VALUES (org_id, 'Accounting test', 'Accounting test AB');
  INSERT INTO public."InboundWebhookEvent" (id, "organizationId", provider, "eventId",
    "eventType", payload, "signatureValid")
  VALUES (event_row_id, org_id, 'fixture', 'event', 'payment.created',
    '{"type":"payment.created","data":{"externalId":"payment"}}', true);

  SELECT * INTO first_claim FROM public.claim_inbound_accounting_webhooks(event_row_id, 1);
  IF first_claim.id IS DISTINCT FROM event_row_id
     OR EXISTS (SELECT 1 FROM public.claim_inbound_accounting_webhooks(event_row_id, 1)) THEN
    RAISE EXCEPTION 'initial_claim_should_be_unique';
  END IF;

  UPDATE public."InboundWebhookEvent" SET "processingDueAt" = LOCALTIMESTAMP - interval '1 minute'
  WHERE id = event_row_id;
  SELECT * INTO next_claim FROM public.claim_inbound_accounting_webhooks(event_row_id, 1);
  IF next_claim.id IS DISTINCT FROM event_row_id OR next_claim."leaseId" = first_claim."leaseId"
     OR public.finish_inbound_accounting_webhook(event_row_id, first_claim."leaseId", NULL) THEN
    RAISE EXCEPTION 'expired_worker_could_complete';
  END IF;
  IF NOT public.finish_inbound_accounting_webhook(event_row_id, next_claim."leaseId", 'temporary_failure')
     OR EXISTS (SELECT 1 FROM public.claim_inbound_accounting_webhooks(event_row_id, 1)) THEN
    RAISE EXCEPTION 'retry_backoff_missing';
  END IF;

  UPDATE public."InboundWebhookEvent" SET "processingDueAt" = LOCALTIMESTAMP - interval '1 minute'
  WHERE id = event_row_id;
  SELECT * INTO next_claim FROM public.claim_inbound_accounting_webhooks(event_row_id, 1);
  IF NOT public.finish_inbound_accounting_webhook(event_row_id, next_claim."leaseId", NULL)
     OR EXISTS (SELECT 1 FROM public.claim_inbound_accounting_webhooks(event_row_id, 1)) THEN
    RAISE EXCEPTION 'completed_event_reclaimed';
  END IF;
END
$test$;

ROLLBACK;
