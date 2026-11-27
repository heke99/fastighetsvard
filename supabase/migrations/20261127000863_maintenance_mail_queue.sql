BEGIN;

CREATE FUNCTION public.queue_maintenance_creation_mail()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_email text;
BEGIN
  PERFORM public.enqueue_outbox_event(
    NEW."organizationId", 'maintenance.mail.internal', 'maintenance_request',
    NEW."id", NULL, '{}'::jsonb, 'maintenance/mail/internal/' || NEW."id"
  );
  SELECT nullif(trim("email"), '') INTO v_email FROM public."Person"
  WHERE "id" = NEW."personId" AND "organizationId" = NEW."organizationId";
  IF v_email IS NOT NULL THEN
    PERFORM public.enqueue_outbox_event(
      NEW."organizationId", 'maintenance.mail.receipt', 'maintenance_request',
      NEW."id", v_email, '{}'::jsonb, 'maintenance/mail/receipt/' || NEW."id"
    );
  END IF;
  RETURN NEW;
END
$function$;

CREATE TRIGGER "MaintenanceRequest_queue_creation_mail"
AFTER INSERT ON public."MaintenanceRequest"
FOR EACH ROW EXECUTE FUNCTION public.queue_maintenance_creation_mail();

REVOKE ALL ON FUNCTION public.queue_maintenance_creation_mail() FROM PUBLIC, anon, authenticated;

CREATE INDEX "OutboxEvent_maintenance_mail_due_idx"
  ON public."OutboxEvent" ("nextAttemptAt", "createdAt", "id")
  WHERE "eventType" IN ('maintenance.mail.internal', 'maintenance.mail.receipt')
    AND "status" IN ('PENDING', 'FAILED', 'PROCESSING');

CREATE FUNCTION public.claim_maintenance_mail(p_worker_id text, p_limit integer DEFAULT 10)
RETURNS SETOF public."OutboxEvent"
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  PERFORM public.assert_service_role();
  RETURN QUERY
  WITH picked AS (
    SELECT "id" FROM public."OutboxEvent"
    WHERE "eventType" IN ('maintenance.mail.internal', 'maintenance.mail.receipt')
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
      "attemptCount" = o."attemptCount" + 1
  FROM picked WHERE o."id" = picked."id"
  RETURNING o.*;
END
$function$;

REVOKE ALL ON FUNCTION public.claim_maintenance_mail(text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_maintenance_mail(text,integer) TO service_role;

GRANT SELECT, UPDATE ON TABLE public."OutboxEvent" TO service_role;

COMMIT;
