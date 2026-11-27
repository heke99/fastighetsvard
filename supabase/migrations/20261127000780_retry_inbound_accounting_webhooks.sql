BEGIN;

ALTER TABLE public."InboundWebhookEvent"
  ADD COLUMN "processingState" text
    CHECK ("processingState" IN ('PENDING', 'PROCESSING', 'PROCESSED', 'FAILED', 'DEAD_LETTER')),
  ADD COLUMN "processingAttempts" integer NOT NULL DEFAULT 0,
  ADD COLUMN "processingLeaseId" text,
  ADD COLUMN "processingDueAt" timestamp(3);

-- Releases only newly authenticated events into the retry queue.
ALTER TABLE public."InboundWebhookEvent"
  ALTER COLUMN "processingState" SET DEFAULT 'PENDING',
  ALTER COLUMN "processingDueAt" SET DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC');

CREATE INDEX "InboundWebhookEvent_retry_due_idx"
  ON public."InboundWebhookEvent" ("processingDueAt", "id")
  WHERE "processingState" IN ('PENDING', 'PROCESSING', 'FAILED');

CREATE FUNCTION public.claim_inbound_accounting_webhooks(p_event_row_id text, p_limit integer)
RETURNS TABLE (id text, "organizationId" text, provider text, payload jsonb, "leaseId" text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
SET timezone = 'UTC'
AS $function$
BEGIN
  PERFORM public.assert_service_role();

  UPDATE public."InboundWebhookEvent" e
  SET "processingState" = 'DEAD_LETTER', "processingError" = 'processing_interrupted',
      "processingLeaseId" = NULL, "processingDueAt" = NULL
  WHERE e."processingState" = 'PROCESSING' AND e."processingAttempts" >= 6
    AND e."processingDueAt" <= CURRENT_TIMESTAMP
    AND (p_event_row_id IS NULL OR e.id = p_event_row_id);

  RETURN QUERY
  WITH candidates AS (
    SELECT e.id
    FROM public."InboundWebhookEvent" e
    WHERE e."signatureValid"
      AND e."processingState" IN ('PENDING', 'PROCESSING', 'FAILED')
      AND e."processingAttempts" < 6 AND e."processingDueAt" <= CURRENT_TIMESTAMP
      AND (p_event_row_id IS NULL OR e.id = p_event_row_id)
    ORDER BY e."processingDueAt", e.id
    FOR UPDATE SKIP LOCKED
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 1), 5))
  )
  UPDATE public."InboundWebhookEvent" e
  SET "processingState" = 'PROCESSING', "processingLeaseId" = gen_random_uuid()::text,
      "processingAttempts" = e."processingAttempts" + 1,
      "processingDueAt" = CURRENT_TIMESTAMP + interval '5 minutes'
  FROM candidates
  WHERE e.id = candidates.id
  RETURNING e.id, e."organizationId", e.provider, e.payload, e."processingLeaseId";
END
$function$;

CREATE FUNCTION public.finish_inbound_accounting_webhook(
  p_event_row_id text, p_lease_id text, p_error text, p_permanent boolean DEFAULT false
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
SET timezone = 'UTC'
AS $function$
BEGIN
  PERFORM public.assert_service_role();
  UPDATE public."InboundWebhookEvent" e
  SET "processingState" = CASE WHEN p_error IS NULL THEN 'PROCESSED'
      WHEN p_permanent OR e."processingAttempts" >= 6 THEN 'DEAD_LETTER' ELSE 'FAILED' END,
      "processedAt" = CASE WHEN p_error IS NULL THEN CURRENT_TIMESTAMP ELSE NULL END,
      "processingError" = p_error,
      "processingLeaseId" = NULL,
      "processingDueAt" = CASE WHEN p_error IS NOT NULL AND NOT p_permanent AND e."processingAttempts" < 6
        THEN CURRENT_TIMESTAMP + make_interval(mins => power(2, e."processingAttempts" - 1)::integer) END
  WHERE e.id = p_event_row_id AND e."processingLeaseId" = p_lease_id
    AND e."processingState" = 'PROCESSING' AND e."processingDueAt" > CURRENT_TIMESTAMP;
  RETURN FOUND;
END
$function$;

REVOKE ALL ON FUNCTION public.claim_inbound_accounting_webhooks(text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finish_inbound_accounting_webhook(text, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_inbound_accounting_webhooks(text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_inbound_accounting_webhook(text, text, text, boolean) TO service_role;

COMMIT;
