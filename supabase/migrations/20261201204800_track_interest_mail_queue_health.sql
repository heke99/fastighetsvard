BEGIN;

CREATE OR REPLACE FUNCTION public.operational_queue_health()
RETURNS TABLE(queue text, pending bigint, retrying bigint, "terminalFailures" bigint, "oldestPendingAt" timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp SET timezone = 'UTC'
AS $$
  WITH queue_names(name) AS (VALUES
    ('webhook_outbox'), ('webhook_delivery'), ('accounting_inbound'),
    ('maintenance_mail'), ('portal_mail'), ('integration_sync')
  ), jobs(name, is_pending, is_retry, is_terminal, created_at) AS (
    SELECT CASE
      WHEN "eventType" IN ('application.submitted', 'contract.activated', 'listing.published') THEN 'webhook_outbox'
      WHEN "eventType" IN ('maintenance.mail.internal', 'maintenance.mail.receipt', 'maintenance.mail.status',
        'maintenance.mail.guest_reply', 'interest.mail.internal', 'interest.mail.receipt') THEN 'maintenance_mail'
      ELSE 'portal_mail'
    END, status <> 'DEAD_LETTER', "attemptCount" > 1 OR status = 'FAILED',
      status = 'DEAD_LETTER', "createdAt" AT TIME ZONE 'UTC'
    FROM public."OutboxEvent"
    WHERE status IN ('PENDING', 'PROCESSING', 'FAILED', 'DEAD_LETTER')
      AND (("webhookEligible" AND "eventType" IN ('application.submitted', 'contract.activated', 'listing.published'))
        OR "eventType" IN ('maintenance.mail.internal', 'maintenance.mail.receipt', 'maintenance.mail.status',
        'maintenance.mail.guest_reply', 'interest.mail.internal', 'interest.mail.receipt',
          'portal.mail.notification', 'portal.mail.message', 'portal.mail.viewing'))
    UNION ALL
    SELECT 'webhook_delivery', status <> 'DEAD_LETTER', attempts > 1 OR status = 'FAILED',
      status = 'DEAD_LETTER', "createdAt" AT TIME ZONE 'UTC'
    FROM public."WebhookDelivery" WHERE status IN ('PENDING', 'FAILED', 'DEAD_LETTER')
    UNION ALL
    SELECT 'accounting_inbound', "processingState" <> 'DEAD_LETTER',
      "processingAttempts" > 1 OR "processingState" = 'FAILED', "processingState" = 'DEAD_LETTER',
      "createdAt" AT TIME ZONE 'UTC'
    FROM public."InboundWebhookEvent" WHERE "signatureValid"
      AND "processingState" IN ('PENDING', 'PROCESSING', 'FAILED', 'DEAD_LETTER')
    UNION ALL
    SELECT 'integration_sync', status IN ('PENDING', 'RUNNING'), "workerAttempts" > 1,
      status IN ('FAILED', 'COMPLETED_WITH_ERRORS'), "createdAt" AT TIME ZONE 'UTC'
    FROM public."IntegrationSyncJob" WHERE status IN ('PENDING', 'RUNNING', 'FAILED', 'COMPLETED_WITH_ERRORS')
  )
  SELECT q.name, count(*) FILTER (WHERE j.is_pending),
    count(*) FILTER (WHERE j.is_pending AND j.is_retry),
    count(*) FILTER (WHERE j.is_terminal), min(j.created_at) FILTER (WHERE j.is_pending)
  FROM queue_names q LEFT JOIN jobs j ON j.name = q.name
  GROUP BY q.name ORDER BY q.name
$$;
REVOKE ALL ON FUNCTION public.operational_queue_health() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.operational_queue_health() TO service_role;

COMMIT;
