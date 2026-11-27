BEGIN;

-- Only events committed after the consumer is installed enter this queue.
-- Previously recorded events remain in the outbox for an explicit replay decision.
ALTER TABLE public."OutboxEvent"
  ADD COLUMN "webhookEligible" boolean NOT NULL DEFAULT false;
ALTER TABLE public."OutboxEvent"
  ALTER COLUMN "webhookEligible" SET DEFAULT true;

CREATE INDEX "OutboxEvent_webhook_dispatch_idx"
  ON public."OutboxEvent" ("nextAttemptAt", "createdAt", "id")
  WHERE "webhookEligible"
    AND "status" IN ('PENDING', 'FAILED')
    AND "eventType" IN ('application.submitted', 'contract.activated', 'listing.published');

CREATE FUNCTION public.dispatch_outbox_webhooks(p_limit integer DEFAULT 25)
RETURNS TABLE (processed integer, deliveries integer, failed integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
SET timezone = 'UTC'
AS $function$
DECLARE
  job public."OutboxEvent"%ROWTYPE;
  event_id text;
  inserted_count integer;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'worker_role_required' USING ERRCODE = '42501';
  END IF;

  processed := 0;
  deliveries := 0;
  failed := 0;
  FOR job IN
    SELECT o.*
    FROM public."OutboxEvent" o
    WHERE o."webhookEligible"
      AND o."eventType" IN ('application.submitted', 'contract.activated', 'listing.published')
      AND (
        (o."status" IN ('PENDING', 'FAILED') AND o."nextAttemptAt" <= CURRENT_TIMESTAMP
          AND (o."leaseExpiresAt" IS NULL OR o."leaseExpiresAt" <= CURRENT_TIMESTAMP))
        OR (o."status" = 'PROCESSING' AND o."leaseExpiresAt" <= CURRENT_TIMESTAMP)
      )
    ORDER BY o."nextAttemptAt", o."createdAt", o."id"
    FOR UPDATE SKIP LOCKED
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 25), 50))
  LOOP
    BEGIN
      event_id := 'evt_' || job."id";
      INSERT INTO public."WebhookDelivery" (
        "organizationId", "subscriptionId", "eventId", "eventType", "payload", "nextAttemptAt"
      )
      SELECT job."organizationId", s."id", event_id, job."eventType",
        jsonb_build_object(
          'id', event_id,
          'type', job."eventType",
          'createdAt', job."createdAt" AT TIME ZONE 'UTC',
          'data', job."payload"
        ),
        CURRENT_TIMESTAMP
      FROM public."WebhookSubscription" s
      WHERE s."organizationId" = job."organizationId"
        AND s."isActive"
        AND s."events" @> ARRAY[job."eventType"]
      ON CONFLICT ("subscriptionId", "eventId") DO NOTHING;
      GET DIAGNOSTICS inserted_count = ROW_COUNT;

      -- The row lock and delivery inserts last until the same transaction
      -- commits. A process interruption cannot leave a partially completed job.
      UPDATE public."OutboxEvent"
      SET "status" = 'COMPLETED', "completedAt" = CURRENT_TIMESTAMP,
          "attemptCount" = "attemptCount" + 1, "providerId" = event_id,
          "claimedAt" = NULL, "claimedBy" = NULL, "leaseExpiresAt" = NULL,
          "lastError" = NULL
      WHERE "id" = job."id";

      processed := processed + 1;
      deliveries := deliveries + inserted_count;
    EXCEPTION WHEN OTHERS THEN
      UPDATE public."OutboxEvent"
      SET "status" = CASE WHEN "attemptCount" >= 5 THEN 'DEAD_LETTER' ELSE 'FAILED' END,
          "attemptCount" = "attemptCount" + 1,
          "nextAttemptAt" = CURRENT_TIMESTAMP + make_interval(
            mins => LEAST(60, power(2, LEAST("attemptCount", 6))::integer)
          ),
          "deadLetterAt" = CASE WHEN "attemptCount" >= 5 THEN CURRENT_TIMESTAMP ELSE NULL END,
          "claimedAt" = NULL, "claimedBy" = NULL, "leaseExpiresAt" = NULL,
          "lastError" = SQLSTATE
      WHERE "id" = job."id";
      failed := failed + 1;
    END;
  END LOOP;

  RETURN NEXT;
END
$function$;

REVOKE ALL ON FUNCTION public.dispatch_outbox_webhooks(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_outbox_webhooks(integer) TO service_role;

COMMIT;
