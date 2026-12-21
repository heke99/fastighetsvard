-- Disposable fixture. Publication and mail must retain their own lifecycle.
BEGIN;
DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  listing text := gen_random_uuid()::text;
  k text := 'listing.status:' || listing;
  receipt text;
  publication text;
  mail text;
  body jsonb := jsonb_build_object('listingId', listing, 'toStatus', 'PUBLISHED');
BEGIN
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (org, 'F77', 'F77 AB');
  receipt := public.enqueue_outbox_event(org, 'listing.status_changed', 'listing', listing, NULL, body, k);
  IF receipt IS DISTINCT FROM public.enqueue_outbox_event(org, 'listing.status_changed', 'listing', listing, NULL, '{}', k)
    OR NOT EXISTS (SELECT FROM public."OutboxEvent" WHERE id = receipt
      AND "organizationId" = org AND "aggregateId" = listing AND payload = body
      AND "idempotencyKey" = k AND NOT "webhookEligible" AND status = 'COMPLETED'
      AND "completedAt" IS NOT NULL AND "providerId" IS NULL AND "attemptCount" = 0) THEN
    RAISE EXCEPTION 'F77 receipt was lost, changed on replay or still pending';
  END IF;
  publication := public.enqueue_outbox_event(org, 'listing.published', 'listing', listing, NULL, body, k || ':publication');
  mail := public.enqueue_outbox_event(org, 'portal.mail.message', 'message', listing, 'fixture@example.invalid', '{}', k || ':mail');
  IF (SELECT count(*) FROM public."OutboxEvent" WHERE id IN (publication, mail)
        AND status = 'PENDING' AND "completedAt" IS NULL AND "webhookEligible") <> 2
     OR EXISTS (SELECT FROM public."WebhookDelivery" WHERE "organizationId" = org) THEN
    RAISE EXCEPTION 'F77 changed independent jobs or created an external delivery';
  END IF;
END;
$test$;
ROLLBACK;
