BEGIN;

DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  oldest timestamptz := '2001-01-01T00:00:00Z';
  before_health record;
  after_health record;
BEGIN
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (org, 'Queue test', 'Queue test AB');
  EXECUTE 'SET LOCAL ROLE service_role';
  SELECT * INTO before_health FROM public.operational_queue_health() WHERE queue = 'portal_mail';
  EXECUTE 'RESET ROLE';
  INSERT INTO public."OutboxEvent" ("organizationId", "eventType", "aggregateType", "aggregateId",
    payload, "idempotencyKey", status, "attemptCount", "createdAt")
    VALUES
      (org, 'portal.mail.message', 'test', 'queued', '{}', org || '-queued', 'FAILED', 2, oldest AT TIME ZONE 'UTC'),
      (org, 'portal.mail.message', 'test', 'dead', '{}', org || '-dead', 'DEAD_LETTER', 6, oldest AT TIME ZONE 'UTC'),
      (org, 'portal.mail.message', 'test', 'sent', '{}', org || '-sent', 'COMPLETED', 1, oldest AT TIME ZONE 'UTC');
  EXECUTE 'SET LOCAL ROLE service_role';
  SELECT * INTO after_health FROM public.operational_queue_health() WHERE queue = 'portal_mail';
  EXECUTE 'RESET ROLE';
  IF after_health.pending <> before_health.pending + 1 OR after_health.retrying <> before_health.retrying + 1
    OR after_health."terminalFailures" <> before_health."terminalFailures" + 1
    OR after_health."oldestPendingAt" IS DISTINCT FROM oldest THEN
    RAISE EXCEPTION 'queue_summary_mismatch: %', row_to_json(after_health);
  END IF;
  IF has_function_privilege('anon', 'public.operational_queue_health()', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.operational_queue_health()', 'EXECUTE') THEN
    RAISE EXCEPTION 'queue_summary_exposed_to_browser';
  END IF;
END;
$test$;

ROLLBACK;
