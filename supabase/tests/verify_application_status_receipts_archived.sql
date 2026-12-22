-- Disposable fixture. Submission and mail must retain their own lifecycle.
BEGIN;
DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  application text := gen_random_uuid()::text;
  k text := 'application.status:' || application || ':1';
  receipt text;
  submission text;
  mail text;
  body jsonb := jsonb_build_object('applicationId', application, 'toStatus', 'SUBMITTED');
BEGIN
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (org, 'K133', 'K133 AB');
  receipt := public.enqueue_outbox_event(org, 'application.status_changed', 'application', application, NULL, body, k);
  IF receipt IS DISTINCT FROM public.enqueue_outbox_event(org, 'application.status_changed', 'application', application, NULL, '{}', k)
    OR NOT EXISTS (SELECT FROM public."OutboxEvent" WHERE id = receipt
      AND "organizationId" = org AND "aggregateId" = application AND payload = body
      AND "idempotencyKey" = k AND NOT "webhookEligible" AND status = 'COMPLETED'
      AND "completedAt" IS NOT NULL AND "providerId" IS NULL AND "attemptCount" = 0) THEN
    RAISE EXCEPTION 'K133 receipt was lost, changed on replay or still pending';
  END IF;
  INSERT INTO public."OutboxEvent" (id, "organizationId", "eventType", "aggregateType", "aggregateId",
    "idempotencyKey", "webhookEligible", "attemptCount", "claimedAt", recipient, payload)
  SELECT gen_random_uuid()::text, org, 'application.status_changed', 'application', application,
    CASE WHEN n = 5 THEN 'other:' || k ELSE k || ':' || n END, n <> 1,
    CASE WHEN n = 2 THEN 1 ELSE 0 END, CASE WHEN n = 3 THEN now() END,
    CASE WHEN n = 4 THEN 'fixture@example.invalid' END, body FROM generate_series(1,5) n;
  IF (SELECT count(*) FROM public."OutboxEvent" WHERE "organizationId" = org
        AND status = 'PENDING' AND "completedAt" IS NULL) <> 5 THEN
    RAISE EXCEPTION 'K133 changed unrelated or in-progress jobs';
  END IF;
  submission := public.enqueue_outbox_event(org, 'application.submitted', 'application', application, NULL, body, k || ':submission');
  mail := public.enqueue_outbox_event(org, 'portal.mail.message', 'message', application, 'fixture@example.invalid', '{}', k || ':mail');
  IF (SELECT count(*) FROM public."OutboxEvent" WHERE id IN (submission, mail)
        AND status = 'PENDING' AND "completedAt" IS NULL AND "webhookEligible") <> 2
     OR EXISTS (SELECT FROM public."WebhookDelivery" WHERE "organizationId" = org) THEN
    RAISE EXCEPTION 'K133 changed independent jobs or created an external delivery';
  END IF;
END;
$test$;
ROLLBACK;
