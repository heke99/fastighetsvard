BEGIN;

CREATE OR REPLACE FUNCTION public.claim_webhook_deliveries(p_limit integer DEFAULT 50)
RETURNS TABLE(id text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  PERFORM public.assert_service_role();
  RETURN QUERY
  WITH due AS (
    SELECT wd.id
    FROM public."WebhookDelivery" wd
    JOIN public."WebhookSubscription" ws
      ON ws.id = wd."subscriptionId" AND ws."organizationId" = wd."organizationId"
    WHERE wd.status IN ('PENDING', 'FAILED')
      AND wd."nextAttemptAt" <= CURRENT_TIMESTAMP
      AND ws."isActive"
    ORDER BY wd."nextAttemptAt", wd.id
    FOR UPDATE OF wd SKIP LOCKED
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 5), 5))
  )
  UPDATE public."WebhookDelivery" wd
  SET "nextAttemptAt" = CURRENT_TIMESTAMP + interval '2 minutes',
      "updatedAt" = CURRENT_TIMESTAMP
  FROM due
  WHERE wd.id = due.id
  RETURNING wd.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.claim_webhook_deliveries(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_webhook_deliveries(integer) TO service_role;

COMMIT;
