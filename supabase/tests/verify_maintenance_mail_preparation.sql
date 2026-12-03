BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  fresh_id text := gen_random_uuid()::text;
  legacy_id text := gen_random_uuid()::text;
  old_worker_id text := gen_random_uuid()::text;
  claimed public."OutboxEvent"%ROWTYPE;
  snapshot jsonb;
BEGIN
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (org_id, 'Mail test', 'Mail test AB');
  INSERT INTO public."OutboxEvent" (id,"organizationId","eventType","aggregateType","aggregateId","payload","idempotencyKey","nextAttemptAt","attemptCount")
    VALUES (fresh_id,org_id,'maintenance.mail.status','maintenance_request',fresh_id,'{"status":"DONE"}',fresh_id,'-infinity',0),
      (legacy_id,org_id,'interest.mail.receipt','public_intake',legacy_id,'{}',legacy_id,'infinity',1),
      (old_worker_id,org_id,'maintenance.mail.receipt','maintenance_request',old_worker_id,'{}',old_worker_id,'infinity',0);

  PERFORM set_config('request.jwt.claim.role','service_role',true);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  EXECUTE 'SET LOCAL ROLE service_role';
  SELECT * INTO STRICT claimed FROM public.claim_maintenance_mail('new-worker',1,true,true);
  IF claimed.id<>fresh_id OR claimed."attemptCount"<>1
    OR claimed.payload IS DISTINCT FROM '{"status":"DONE","deliveryPhase":"preparing"}'::jsonb
    THEN RAISE EXCEPTION 'fresh_job_preparation_not_persisted'; END IF;

  -- The worker can exit before it has written a snapshot or called the provider.
  UPDATE public."OutboxEvent" SET "leaseExpiresAt"='-infinity' WHERE id=fresh_id;
  SELECT * INTO STRICT claimed FROM public.claim_maintenance_mail('new-worker-2',1,true,true);
  IF claimed.id<>fresh_id OR claimed."attemptCount"<>2
    OR claimed.payload IS DISTINCT FROM '{"status":"DONE","deliveryPhase":"preparing"}'::jsonb
    THEN RAISE EXCEPTION 'preparation_phase_not_preserved_after_expired_claim'; END IF;

  snapshot := claimed.payload || jsonb_build_object('deliveryPhase','prepared','firstAttemptAt',CURRENT_TIMESTAMP,'frozenEmail','synthetic');
  UPDATE public."OutboxEvent" SET payload=snapshot,"leaseExpiresAt"='-infinity' WHERE id=fresh_id;
  SELECT * INTO STRICT claimed FROM public.claim_maintenance_mail('new-worker-3',1,true,true);
  IF claimed.id<>fresh_id OR claimed."attemptCount"<>3 OR claimed.payload IS DISTINCT FROM snapshot
    THEN RAISE EXCEPTION 'frozen_job_payload_changed_on_claim'; END IF;
  UPDATE public."OutboxEvent" SET status='COMPLETED' WHERE id=fresh_id;

  UPDATE public."OutboxEvent" SET "nextAttemptAt"='-infinity' WHERE id=legacy_id;
  SELECT * INTO STRICT claimed FROM public.claim_maintenance_mail('new-worker',1,true,true);
  IF claimed.id<>legacy_id OR claimed."attemptCount"<>2 OR claimed.payload IS DISTINCT FROM '{}'::jsonb
    THEN RAISE EXCEPTION 'legacy_claim_was_mistaken_for_safe_preparation'; END IF;

  UPDATE public."OutboxEvent" SET "nextAttemptAt"='-infinity' WHERE id=old_worker_id;
  SELECT * INTO STRICT claimed FROM public.claim_maintenance_mail('old-worker',1,true);
  IF claimed.id<>old_worker_id OR claimed."attemptCount"<>1 OR claimed.payload IS DISTINCT FROM '{}'::jsonb
    THEN RAISE EXCEPTION 'old_worker_was_mistaken_for_tracking_worker'; END IF;
END
$test$;

ROLLBACK;
