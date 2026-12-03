BEGIN;

CREATE FUNCTION public.claim_maintenance_mail(
  p_worker_id text, p_limit integer, p_extended_events boolean, p_track_preparation boolean
)
RETURNS SETOF public."OutboxEvent"
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  PERFORM public.assert_service_role();
  RETURN QUERY
  WITH picked AS (
    SELECT "id" FROM public."OutboxEvent"
    WHERE ("eventType" IN ('maintenance.mail.internal', 'maintenance.mail.receipt', 'interest.mail.internal', 'interest.mail.receipt')
      OR (p_extended_events IS TRUE AND "eventType" IN ('maintenance.mail.guest_reply', 'maintenance.mail.status')))
      AND (("status" IN ('PENDING', 'FAILED') AND "nextAttemptAt" <= CURRENT_TIMESTAMP)
        OR ("status" = 'PROCESSING' AND "leaseExpiresAt" <= CURRENT_TIMESTAMP))
    ORDER BY "nextAttemptAt", "createdAt", "id"
    FOR UPDATE SKIP LOCKED
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 10), 10))
  )
  UPDATE public."OutboxEvent" o
  SET "status" = 'PROCESSING',
      "claimedAt" = CURRENT_TIMESTAMP,
      "claimedBy" = p_worker_id,
      "leaseExpiresAt" = CURRENT_TIMESTAMP + interval '2 minutes',
      "attemptCount" = o."attemptCount" + 1,
      "payload" = CASE WHEN p_track_preparation IS TRUE AND o."attemptCount" = 0
        AND jsonb_typeof(o."payload") = 'object'
        AND NOT (o."payload" ?| ARRAY['deliveryPhase', 'firstAttemptAt', 'frozenEmail'])
        THEN o."payload" || '{"deliveryPhase":"preparing"}'::jsonb
        ELSE o."payload" END
  FROM picked WHERE o."id" = picked."id"
  RETURNING o.*;
END
$function$;
REVOKE ALL ON FUNCTION public.claim_maintenance_mail(text,integer,boolean,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_maintenance_mail(text,integer,boolean,boolean) TO service_role;

-- Earlier workers must keep their original capabilities. Only the worker
-- that sends exclusively from a stored snapshot can mark an untouched job.
CREATE OR REPLACE FUNCTION public.claim_maintenance_mail(p_worker_id text, p_limit integer, p_extended_events boolean)
RETURNS SETOF public."OutboxEvent"
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT * FROM public.claim_maintenance_mail(p_worker_id, p_limit, p_extended_events, false)
$function$;

COMMIT;
