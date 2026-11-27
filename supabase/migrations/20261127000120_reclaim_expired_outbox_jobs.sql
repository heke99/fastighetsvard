BEGIN;

CREATE OR REPLACE FUNCTION public.claim_outbox_jobs(
  p_worker_id text,
  p_limit integer DEFAULT 25,
  p_lease_seconds integer DEFAULT 60
)
RETURNS SETOF public."OutboxEvent"
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'worker_role_required' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  WITH picked AS (
    SELECT "id"
    FROM public."OutboxEvent"
    WHERE (
      "status" IN ('PENDING', 'FAILED')
      AND "nextAttemptAt" <= CURRENT_TIMESTAMP
      AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" <= CURRENT_TIMESTAMP)
    ) OR (
      "status" = 'PROCESSING'
      AND "leaseExpiresAt" <= CURRENT_TIMESTAMP
    )
    ORDER BY "createdAt", "id"
    FOR UPDATE SKIP LOCKED
    LIMIT GREATEST(1, LEAST(p_limit, 100))
  )
  UPDATE public."OutboxEvent" o
  SET "status" = 'PROCESSING',
      "claimedAt" = CURRENT_TIMESTAMP,
      "claimedBy" = p_worker_id,
      "leaseExpiresAt" = CURRENT_TIMESTAMP + make_interval(secs => GREATEST(p_lease_seconds, 1)),
      "attemptCount" = o."attemptCount" + 1
  FROM picked
  WHERE o."id" = picked."id"
  RETURNING o.*;
END;
$function$;

REVOKE ALL ON FUNCTION public.claim_outbox_jobs(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_outbox_jobs(text, integer, integer) TO service_role;

COMMIT;
