BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  inactive_connection text := gen_random_uuid()::text;
  edited_connection text := gen_random_uuid()::text;
  active_connection text := gen_random_uuid()::text;
  older_worker_connection text := gen_random_uuid()::text;
  inactive_job text;
  edited_job text;
  active_job text;
  older_worker_job text;
  result jsonb;
BEGIN
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (org_id, 'Synthetic sync test', 'Synthetic sync test AB');
  INSERT INTO public."IntegrationConnection" (id, "organizationId", provider, name, settings)
  VALUES (inactive_connection, org_id, 'synthetic-inactive', 'Inactive fixture', '{}'),
    (edited_connection, org_id, 'synthetic-edited', 'Edited fixture', '{}'),
    (active_connection, org_id, 'mock', 'Active fixture', '{}'),
    (older_worker_connection, org_id, 'synthetic-older-worker', 'Older worker fixture', '{}');
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  EXECUTE 'SET LOCAL ROLE service_role';
  inactive_job := public.enqueue_integration_sync_job(org_id, inactive_connection, 'customers', NULL)->>'id';
  edited_job := public.enqueue_integration_sync_job(org_id, edited_connection, 'customers', NULL)->>'id';
  active_job := public.enqueue_integration_sync_job(org_id, active_connection, 'customers', NULL)->>'id';
  older_worker_job := public.enqueue_integration_sync_job(org_id, older_worker_connection, 'customers', NULL)->>'id';
  EXECUTE 'RESET ROLE';

  UPDATE public."IntegrationConnection" SET "isActive" = false WHERE id IN (inactive_connection, older_worker_connection);
  UPDATE public."IntegrationConnection" SET settings='{"customers":[]}' WHERE id=edited_connection;
  UPDATE public."IntegrationSyncJob" SET "nextAttemptAt"=clock_timestamp()-interval '3 minutes' WHERE id=inactive_job;
  UPDATE public."IntegrationSyncJob" SET "nextAttemptAt"=clock_timestamp()-interval '2 minutes' WHERE id=edited_job;

  EXECUTE 'SET LOCAL ROLE service_role';
  result := public.claim_integration_sync_job(org_id, older_worker_job);
  IF result IS NOT NULL OR (SELECT status FROM public."IntegrationSyncJob" WHERE id=older_worker_job)<>'FAILED'
    THEN RAISE EXCEPTION 'prior_worker_claim_contract_changed'; END IF;

  IF public.claim_integration_sync_job(org_id||'-other', inactive_job, true) IS NOT NULL
    OR (SELECT status FROM public."IntegrationSyncJob" WHERE id=inactive_job)<>'PENDING'
    THEN RAISE EXCEPTION 'claim_ignored_organization_scope'; END IF;

  result := public.claim_integration_sync_job(org_id, NULL, true);
  IF result IS DISTINCT FROM '{"discarded":true}'::jsonb OR NOT EXISTS (
    SELECT 1 FROM public."IntegrationSyncJob" WHERE id=inactive_job AND status='FAILED'
      AND "claimToken" IS NULL AND "leaseUntil" IS NULL AND "workerAttempts"=0
  ) THEN RAISE EXCEPTION 'inactive_connection_discard_not_reported'; END IF;

  result := public.claim_integration_sync_job(org_id, NULL, true);
  IF result IS DISTINCT FROM '{"discarded":true}'::jsonb OR NOT EXISTS (
    SELECT 1 FROM public."IntegrationSyncJob" WHERE id=edited_job AND status='FAILED'
      AND "claimToken" IS NULL AND "leaseUntil" IS NULL AND "workerAttempts"=0
  ) THEN RAISE EXCEPTION 'changed_source_discard_not_reported'; END IF;

  result := public.claim_integration_sync_job(org_id, NULL, true);
  IF result->>'id' IS DISTINCT FROM active_job OR result->>'status' IS DISTINCT FROM 'RUNNING'
    OR result->>'claimToken' IS NULL OR public.claim_integration_sync_job(org_id, NULL, true) IS NOT NULL
    THEN RAISE EXCEPTION 'healthy_job_not_claimed_or_busy_queue_not_empty'; END IF;
END
$test$;

ROLLBACK;
