BEGIN;

-- Existing unleased jobs remain historical. New managed jobs have one owner,
-- immutable source rows and transactionally stored domain-command receipts.
ALTER TABLE public."IntegrationSyncJob"
  ADD COLUMN managed boolean NOT NULL DEFAULT false,
  ADD COLUMN "claimToken" uuid,
  ADD COLUMN "leaseUntil" timestamptz,
  ADD COLUMN "nextAttemptAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "workerAttempts" integer NOT NULL DEFAULT 0,
  ADD COLUMN checkpoint jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN "actorUserId" text,
  ADD COLUMN "itemsTotal" integer NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX integration_sync_one_managed_active
  ON public."IntegrationSyncJob" ("connectionId")
  WHERE managed AND status IN ('PENDING', 'RUNNING');
CREATE INDEX integration_sync_reclaim
  ON public."IntegrationSyncJob" ("nextAttemptAt", "createdAt", id)
  WHERE managed AND status IN ('PENDING', 'RUNNING');
CREATE INDEX integration_sync_legacy_active ON public."IntegrationSyncJob" ("createdAt",id)
  WHERE NOT managed AND status IN ('PENDING','RUNNING');
CREATE INDEX integration_sync_retention ON public."IntegrationSyncJob" ("finishedAt",id)
  WHERE managed AND status IN ('COMPLETED','COMPLETED_WITH_ERRORS','FAILED');

CREATE TABLE public."IntegrationSyncItem" (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "jobId" text NOT NULL REFERENCES public."IntegrationSyncJob"(id) ON DELETE CASCADE,
  "organizationId" text NOT NULL REFERENCES public."Organization"(id) ON DELETE CASCADE,
  domain text NOT NULL CHECK (domain IN ('customers', 'invoices', 'payments')),
  "externalId" text NOT NULL CHECK (length("externalId") BETWEEN 1 AND 200),
  "sourceHash" text NOT NULL,
  payload jsonb,
  state text NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING', 'DONE', 'FAILED')),
  outcome text CHECK (outcome IN ('created', 'updated', 'skipped', 'review')),
  receipts jsonb NOT NULL DEFAULT '{}'::jsonb,
  attempts integer NOT NULL DEFAULT 0,
  "nextAttemptAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastError" text,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" timestamptz,
  UNIQUE ("jobId", domain, "externalId")
);
ALTER TABLE public."IntegrationSyncItem" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."IntegrationSyncItem" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public."IntegrationSyncItem" TO service_role;
CREATE INDEX integration_sync_pending_items
  ON public."IntegrationSyncItem" ("jobId", "nextAttemptAt", domain, id) WHERE state = 'PENDING';
CREATE INDEX integration_sync_recovery_payloads ON public."IntegrationSyncItem" ("jobId",id) WHERE payload IS NOT NULL;

CREATE FUNCTION public.enqueue_integration_sync_job(
  p_organization_id text, p_connection_id text, p_job_type text, p_actor_user_id text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp
AS $function$
DECLARE v_job public."IntegrationSyncJob"%ROWTYPE; v_connection public."IntegrationConnection"%ROWTYPE;
BEGIN
  PERFORM public.assert_service_role();
  IF p_job_type IS NULL OR p_job_type NOT IN ('customers','invoices','payments','full') THEN
    RAISE EXCEPTION 'invalid_sync_job_type' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_connection FROM public."IntegrationConnection"
    WHERE id = p_connection_id AND "organizationId" = p_organization_id AND "isActive" FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'integration_unavailable' USING ERRCODE = '42501'; END IF;
  IF p_actor_user_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public."User" WHERE id = p_actor_user_id AND "organizationId" = p_organization_id AND "isActive"
  ) THEN RAISE EXCEPTION 'invalid_sync_actor' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_job FROM public."IntegrationSyncJob"
    WHERE "connectionId" = p_connection_id AND managed AND status IN ('PENDING','RUNNING')
    ORDER BY "createdAt", id LIMIT 1;
  IF FOUND THEN RETURN to_jsonb(v_job) || jsonb_build_object('alreadyQueued',true); END IF;
  INSERT INTO public."IntegrationSyncJob" ("organizationId","connectionId","jobType",status,managed,"actorUserId",checkpoint)
    VALUES (p_organization_id,p_connection_id,p_job_type,'PENDING',true,p_actor_user_id,
      jsonb_build_object('sourceFingerprint',encode(digest(jsonb_build_object('provider',v_connection.provider,'settings',v_connection.settings)::text,'sha256'),'hex')))
    RETURNING * INTO v_job;
  PERFORM public.write_audit_event(p_organization_id,'integration_sync_queued','integration_sync_job',v_job.id,
    NULL,jsonb_build_object('jobType',p_job_type),'system',p_actor_user_id,NULL);
  RETURN to_jsonb(v_job) || jsonb_build_object('alreadyQueued',false);
END;
$function$;

CREATE FUNCTION public.claim_integration_sync_job(p_organization_id text DEFAULT NULL, p_job_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp
AS $function$
DECLARE v_job public."IntegrationSyncJob"%ROWTYPE; v_fingerprint text; v_retired record;
BEGIN
  PERFORM public.assert_service_role();
  -- Legacy jobs have no recoverable checkpoints. Retire only clearly stale
  -- status records; a fresh managed run reconciles canonical external IDs.
  FOR v_retired IN
    UPDATE public."IntegrationSyncJob" SET status='FAILED',"finishedAt"=CURRENT_TIMESTAMP,
      error='Ett äldre synkjobb avbröts. Starta en ny synkronisering; redan sparade resultat stäms av.'
    WHERE id IN (SELECT id FROM public."IntegrationSyncJob" WHERE NOT managed AND status IN ('PENDING','RUNNING')
      AND COALESCE("startedAt","createdAt")<clock_timestamp()-interval '24 hours'
      AND (p_organization_id IS NULL OR "organizationId"=p_organization_id)
      ORDER BY "createdAt",id FOR UPDATE SKIP LOCKED LIMIT 100)
    RETURNING id,"organizationId"
  LOOP
    PERFORM public.write_audit_event(v_retired."organizationId",'integration_sync_retired','integration_sync_job',v_retired.id,
      NULL,jsonb_build_object('reason','legacy_job_expired'),'system',NULL,NULL);
  END LOOP;
  -- Recovery payloads have a 30-day retention window after terminal completion.
  -- Bound each scheduled sweep; safe status/count history remains available.
  UPDATE public."IntegrationSyncItem" SET payload=NULL WHERE id IN (
    SELECT i.id FROM public."IntegrationSyncItem" i JOIN public."IntegrationSyncJob" j ON j.id=i."jobId"
    WHERE i.payload IS NOT NULL AND j.managed AND j.status IN ('COMPLETED','COMPLETED_WITH_ERRORS','FAILED')
      AND (p_organization_id IS NULL OR j."organizationId"=p_organization_id)
      AND j."finishedAt"<clock_timestamp()-interval '30 days' ORDER BY j."finishedAt",i.id LIMIT 500
  );
  UPDATE public."IntegrationSyncJob" SET checkpoint='{"expired":true}'::jsonb WHERE id IN (
    SELECT id FROM public."IntegrationSyncJob" WHERE managed AND status IN ('COMPLETED','COMPLETED_WITH_ERRORS','FAILED')
      AND (p_organization_id IS NULL OR "organizationId"=p_organization_id)
      AND "finishedAt"<clock_timestamp()-interval '30 days' AND checkpoint IS DISTINCT FROM '{"expired":true}'::jsonb
    ORDER BY "finishedAt",id FOR UPDATE SKIP LOCKED LIMIT 10
  );
  SELECT * INTO v_job FROM public."IntegrationSyncJob"
    WHERE managed AND status IN ('PENDING','RUNNING') AND "nextAttemptAt" <= clock_timestamp()
      AND ("claimToken" IS NULL OR "leaseUntil" IS NULL OR "leaseUntil" <= clock_timestamp())
      AND (p_organization_id IS NULL OR "organizationId" = p_organization_id)
      AND (p_job_id IS NULL OR id = p_job_id)
    ORDER BY "nextAttemptAt", "createdAt", id FOR UPDATE SKIP LOCKED LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF NOT EXISTS (SELECT 1 FROM public."IntegrationConnection" WHERE id=v_job."connectionId" AND "organizationId"=v_job."organizationId" AND "isActive") THEN
    UPDATE public."IntegrationSyncJob" SET status='FAILED',"finishedAt"=CURRENT_TIMESTAMP,
      "claimToken"=NULL,"leaseUntil"=NULL,error='Anslutningen är inaktiv. Aktivera den före återupptagning.' WHERE id=v_job.id;
    RETURN NULL;
  END IF;
  SELECT encode(digest(jsonb_build_object('provider',provider,'settings',settings)::text,'sha256'),'hex') INTO v_fingerprint
    FROM public."IntegrationConnection" WHERE id=v_job."connectionId";
  IF v_fingerprint IS DISTINCT FROM v_job.checkpoint->>'sourceFingerprint' THEN
    UPDATE public."IntegrationSyncJob" SET status='FAILED',"finishedAt"=CURRENT_TIMESTAMP,"claimToken"=NULL,"leaseUntil"=NULL,
      error='Anslutningens datakälla har ändrats. Starta en ny synkronisering.' WHERE id=v_job.id;
    RETURN NULL;
  END IF;
  UPDATE public."IntegrationSyncJob" SET status = 'RUNNING', "claimToken" = gen_random_uuid(),
    "leaseUntil" = clock_timestamp() + interval '90 seconds', "workerAttempts" = "workerAttempts" + 1,
    "startedAt" = COALESCE("startedAt",CURRENT_TIMESTAMP), "finishedAt" = NULL
    WHERE id = v_job.id RETURNING * INTO v_job;
  RETURN to_jsonb(v_job);
END;
$function$;

CREATE FUNCTION public.assert_integration_sync_claim(p_job_id text, p_claim_token uuid)
RETURNS public."IntegrationSyncJob" LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp
AS $function$
DECLARE v_job public."IntegrationSyncJob"%ROWTYPE; v_fingerprint text;
BEGIN
  PERFORM public.assert_service_role();
  SELECT * INTO v_job FROM public."IntegrationSyncJob" WHERE id = p_job_id FOR UPDATE;
  IF NOT FOUND OR NOT v_job.managed OR v_job.status <> 'RUNNING' OR p_claim_token IS NULL
    OR v_job."claimToken" IS DISTINCT FROM p_claim_token OR v_job."leaseUntil" IS NULL OR v_job."leaseUntil" <= clock_timestamp() THEN
    RAISE EXCEPTION 'integration_sync_lease_lost' USING ERRCODE = 'PT409';
  END IF;
  -- Freeze the connection for this transaction so a provider/settings edit
  -- cannot reinterpret a saved row under a different external identity scope.
  SELECT encode(digest(jsonb_build_object('provider',provider,'settings',settings)::text,'sha256'),'hex') INTO v_fingerprint
    FROM public."IntegrationConnection" WHERE id=v_job."connectionId" AND "organizationId"=v_job."organizationId" AND "isActive" FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'integration_unavailable' USING ERRCODE = '42501';
  END IF;
  IF v_fingerprint IS DISTINCT FROM v_job.checkpoint->>'sourceFingerprint' THEN
    RAISE EXCEPTION 'sync_source_configuration_changed' USING ERRCODE='PT409'; END IF;
  UPDATE public."IntegrationSyncJob" SET "leaseUntil" = clock_timestamp() + interval '90 seconds' WHERE id = v_job.id;
  RETURN v_job;
END;
$function$;

CREATE FUNCTION public.append_integration_sync_page(
  p_job_id text, p_claim_token uuid, p_domain text, p_cursor text, p_next_cursor text, p_items jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp
AS $function$
DECLARE v_job public."IntegrationSyncJob"%ROWTYPE; v_phase jsonb; v_item jsonb; v_hash text; v_existing text;
  v_page_hash text; v_source_hash text;
BEGIN
  v_job := public.assert_integration_sync_claim(p_job_id,p_claim_token);
  IF p_domain IS NULL OR p_domain NOT IN ('customers','invoices','payments')
    OR (v_job."jobType" <> 'full' AND v_job."jobType" <> p_domain)
    OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) > 100
    OR octet_length(p_items::text) > 2097152 OR length(COALESCE(p_cursor,'')) > 2000 OR length(COALESCE(p_next_cursor,'')) > 2000
    OR (p_next_cursor IS NOT NULL AND p_next_cursor IS NOT DISTINCT FROM p_cursor) THEN
    RAISE EXCEPTION 'invalid_sync_source_page' USING ERRCODE = '22023';
  END IF;
  v_phase := COALESCE(v_job.checkpoint->p_domain,'{}'::jsonb);
  v_page_hash := encode(digest(jsonb_build_object('cursor',p_cursor,'next',p_next_cursor,'items',p_items)::text,'sha256'),'hex');
  IF v_phase->>'lastPageHash' = v_page_hash THEN RETURN to_jsonb(v_job); END IF;
  IF COALESCE(v_phase->>'state','LOADING') <> 'LOADING' OR (v_phase->>'cursor') IS DISTINCT FROM p_cursor THEN
    RAISE EXCEPTION 'sync_source_cursor_conflict' USING ERRCODE = 'PT409';
  END IF;
  SELECT encode(digest(jsonb_build_object('provider',provider,'settings',settings)::text,'sha256'),'hex') INTO v_source_hash
    FROM public."IntegrationConnection" WHERE id = v_job."connectionId";
  IF v_source_hash IS DISTINCT FROM v_job.checkpoint->>'sourceFingerprint' THEN
    RAISE EXCEPTION 'sync_source_configuration_changed' USING ERRCODE = '22023';
  END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    IF jsonb_typeof(v_item) IS DISTINCT FROM 'object' OR length(COALESCE(v_item->>'externalId','')) NOT BETWEEN 1 AND 200
      OR octet_length(v_item::text) > 131072 THEN RAISE EXCEPTION 'invalid_sync_source_row' USING ERRCODE = '22023'; END IF;
    v_hash := encode(digest(v_item::text,'sha256'),'hex');
    SELECT "sourceHash" INTO v_existing FROM public."IntegrationSyncItem"
      WHERE "jobId" = p_job_id AND domain = p_domain AND "externalId" = v_item->>'externalId';
    IF FOUND AND v_existing <> v_hash THEN RAISE EXCEPTION 'sync_source_identity_conflict' USING ERRCODE = '22023'; END IF;
    INSERT INTO public."IntegrationSyncItem" ("jobId","organizationId",domain,"externalId","sourceHash",payload)
      VALUES (p_job_id,v_job."organizationId",p_domain,v_item->>'externalId',v_hash,v_item)
      ON CONFLICT ("jobId",domain,"externalId") DO NOTHING;
  END LOOP;
  v_phase := jsonb_build_object('state',CASE WHEN p_next_cursor IS NULL THEN 'LOADED' ELSE 'LOADING' END,
    'cursor',p_next_cursor,'lastPageHash',v_page_hash,'failures',0);
  UPDATE public."IntegrationSyncJob" SET checkpoint = jsonb_set(checkpoint,ARRAY[p_domain],v_phase),
    "itemsTotal" = (SELECT count(*) FROM public."IntegrationSyncItem" WHERE "jobId" = p_job_id)
    WHERE id = p_job_id RETURNING * INTO v_job;
  RETURN to_jsonb(v_job);
END;
$function$;

CREATE FUNCTION public.fail_integration_sync_phase(p_job_id text,p_claim_token uuid,p_domain text,p_error text,p_permanent boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_job public."IntegrationSyncJob"%ROWTYPE; v_phase jsonb; v_failures integer;
BEGIN
  v_job := public.assert_integration_sync_claim(p_job_id,p_claim_token);
  IF p_domain IS NULL OR p_domain NOT IN ('customers','invoices','payments') OR (v_job."jobType" <> 'full' AND v_job."jobType" <> p_domain) THEN
    RAISE EXCEPTION 'invalid_sync_domain' USING ERRCODE = '22023'; END IF;
  v_phase := COALESCE(v_job.checkpoint->p_domain,'{}'::jsonb);
  IF v_phase->>'state' = 'LOADED' THEN RETURN to_jsonb(v_job); END IF;
  v_failures := COALESCE((v_phase->>'failures')::integer,0) + 1;
  v_phase := v_phase || jsonb_build_object('failures',v_failures,'error',left(COALESCE(p_error,'source_unavailable'),120),
    'state',CASE WHEN p_permanent OR v_failures >= 5 THEN 'FAILED' ELSE 'LOADING' END,
    'nextAttemptAt',clock_timestamp() + make_interval(secs => LEAST(300,5 * (2 ^ LEAST(v_failures,6))::integer)));
  UPDATE public."IntegrationSyncJob" SET checkpoint = jsonb_set(checkpoint,ARRAY[p_domain],v_phase) WHERE id = p_job_id RETURNING * INTO v_job;
  RETURN to_jsonb(v_job);
END;
$function$;

-- Fixed operation allowlist: no arbitrary SQL/function dispatch. Every domain
-- write and its replay receipt commit under the same job and item row locks.
CREATE FUNCTION public.execute_integration_sync_command(
  p_job_id text,p_claim_token uuid,p_item_id text,p_command_key text,p_operation text,p_args jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp
AS $function$
DECLARE v_job public."IntegrationSyncJob"%ROWTYPE; v_item public."IntegrationSyncItem"%ROWTYPE;
  v_hash text; v_receipt jsonb; v_result jsonb; v_reference public."ExternalReference"%ROWTYPE; v_provider text;
BEGIN
  v_job := public.assert_integration_sync_claim(p_job_id,p_claim_token);
  SELECT * INTO v_item FROM public."IntegrationSyncItem" WHERE id = p_item_id AND "jobId" = p_job_id FOR UPDATE;
  IF NOT FOUND OR v_item."organizationId" <> v_job."organizationId" OR v_item.state <> 'PENDING'
    OR length(COALESCE(p_command_key,'')) NOT BETWEEN 1 AND 200 OR jsonb_typeof(p_args) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'invalid_sync_command_context' USING ERRCODE = '42501'; END IF;
  v_hash := encode(digest(jsonb_build_object('operation',p_operation,'args',p_args)::text,'sha256'),'hex');
  v_receipt := v_item.receipts->p_command_key;
  IF v_receipt IS NOT NULL THEN
    IF v_receipt->>'hash' <> v_hash THEN RAISE EXCEPTION 'sync_command_payload_conflict' USING ERRCODE = 'PT409'; END IF;
    RETURN v_receipt->'result';
  END IF;
  SELECT provider INTO v_provider FROM public."IntegrationConnection" WHERE id = v_job."connectionId";
  IF p_operation <> 'audit' AND (p_args->>'p_organization_id' IS DISTINCT FROM v_job."organizationId"
    OR p_args->>'p_external_system' IS DISTINCT FROM v_provider) THEN
    RAISE EXCEPTION 'sync_command_scope_mismatch' USING ERRCODE = '42501'; END IF;
  CASE p_operation
    WHEN 'queue_review' THEN
      -- Missing invoice customers get their own identity review first. That
      -- related identity must come from this immutable invoice snapshot.
      IF NOT COALESCE((v_item.domain='invoices' AND p_args->>'p_entity_type'='customer'
        AND p_args->>'p_external_id'=v_item.payload->>'externalCustomerId'),false) AND (
        p_args->>'p_external_id' IS DISTINCT FROM v_item."externalId"
        OR (v_item.domain='customers' AND p_args->>'p_entity_type' IS DISTINCT FROM 'customer')
        OR (v_item.domain='payments' AND p_args->>'p_entity_type' IS DISTINCT FROM 'payment')
        OR (v_item.domain='invoices' AND COALESCE(p_args->>'p_entity_type','') NOT IN ('invoice','credit_note'))) THEN
        RAISE EXCEPTION 'sync_command_identity_mismatch' USING ERRCODE = '42501'; END IF;
      v_result := public.queue_sync_review(v_job."organizationId",p_job_id,p_args->>'p_entity_type',v_provider,
        p_args->>'p_external_id',p_args->'p_payload',p_args->>'p_reason');
      -- Keep receipts minimal; the separate protected review owns its payload.
      v_result := jsonb_build_object('id',v_result->>'id','status',v_result->>'status');
    WHEN 'persist_invoice' THEN
      IF v_item.domain <> 'invoices' OR p_args->>'p_external_id' IS DISTINCT FROM v_item."externalId" THEN
        RAISE EXCEPTION 'sync_command_identity_mismatch' USING ERRCODE = '42501'; END IF;
      v_result := public.persist_external_invoice(v_job."organizationId",v_provider,p_args->>'p_entity_type',v_item."externalId",
        p_args->>'p_person_id',p_args->>'p_contract_id',p_args->>'p_unit_id',p_args->>'p_credits_invoice_id',
        (p_args->>'p_status')::public."InvoiceStatus",p_args->'p_invoice',p_args->>'p_source_version',(p_args->>'p_source_updated_at')::timestamp);
    WHEN 'apply_payment' THEN
      IF v_item.domain <> 'payments' OR p_args->>'p_external_payment_id' IS DISTINCT FROM v_item."externalId" THEN
        RAISE EXCEPTION 'sync_command_identity_mismatch' USING ERRCODE = '42501'; END IF;
      v_result := public.apply_external_payment(v_job."organizationId",v_provider,v_item."externalId",p_args->>'p_external_invoice_id',
        (p_args->>'p_amount')::numeric,p_args->>'p_currency',(p_args->>'p_paid_at')::timestamp,
        p_args->>'p_method',p_args->>'p_reference',(p_args->>'p_source_updated_at')::timestamp);
    WHEN 'customer_reference' THEN
      IF v_item.domain <> 'customers' OR p_args->>'p_external_id' IS DISTINCT FROM v_item."externalId" OR NOT EXISTS (
        SELECT 1 FROM public."Person" WHERE id = p_args->>'p_person_id' AND "organizationId" = v_job."organizationId" AND NOT "protectedIdentity"
      ) THEN RAISE EXCEPTION 'sync_customer_identity_unavailable' USING ERRCODE = '42501'; END IF;
      INSERT INTO public."ExternalReference" (id,"organizationId","externalSystem","entityType","externalId","personId","syncStatus","lastSyncedAt","sourceVersion","sourceUpdatedAt",metadata)
        VALUES (gen_random_uuid()::text,v_job."organizationId",v_provider,'customer',v_item."externalId",p_args->>'p_person_id','synced',
          CURRENT_TIMESTAMP,p_args->>'p_source_version',(p_args->>'p_source_updated_at')::timestamp,p_args->'p_metadata')
        ON CONFLICT ("organizationId","externalSystem","entityType","externalId") DO UPDATE SET
          "lastSyncedAt"=EXCLUDED."lastSyncedAt", "syncStatus"=EXCLUDED."syncStatus",
          "sourceVersion"=EXCLUDED."sourceVersion", "sourceUpdatedAt"=EXCLUDED."sourceUpdatedAt", metadata=EXCLUDED.metadata
        WHERE "ExternalReference"."personId" IS NOT DISTINCT FROM EXCLUDED."personId"
        RETURNING * INTO v_reference;
      IF NOT FOUND THEN RAISE EXCEPTION 'sync_customer_reference_conflict' USING ERRCODE = 'PT409'; END IF;
      v_result := jsonb_build_object('id',v_reference.id,'personId',v_reference."personId");
    WHEN 'audit' THEN
      IF p_args->>'organizationId' IS DISTINCT FROM v_job."organizationId" THEN
        RAISE EXCEPTION 'sync_audit_scope_mismatch' USING ERRCODE = '42501'; END IF;
      v_result := to_jsonb(public.write_audit_event(v_job."organizationId",p_args->>'action',p_args->>'entityType',p_args->>'entityId',
        p_args->'before',p_args->'after',COALESCE(p_args->>'actorType','system'),p_args->>'actorId',p_args->>'correlationId'));
    ELSE RAISE EXCEPTION 'invalid_sync_operation' USING ERRCODE = '22023';
  END CASE;
  UPDATE public."IntegrationSyncItem" SET receipts = jsonb_set(receipts,ARRAY[p_command_key],jsonb_build_object('hash',v_hash,'result',v_result)) WHERE id = p_item_id;
  RETURN v_result;
END;
$function$;

CREATE FUNCTION public.finish_integration_sync_item(p_job_id text,p_claim_token uuid,p_item_id text,p_outcome text,p_error text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_job public."IntegrationSyncJob"%ROWTYPE; v_item public."IntegrationSyncItem"%ROWTYPE;
BEGIN
  v_job := public.assert_integration_sync_claim(p_job_id,p_claim_token);
  SELECT * INTO v_item FROM public."IntegrationSyncItem" WHERE id = p_item_id AND "jobId" = p_job_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'sync_item_missing' USING ERRCODE = '42501'; END IF;
  IF v_item.state = 'DONE' THEN RETURN true; END IF;
  IF p_error IS NULL THEN
    IF p_outcome IS NULL OR p_outcome NOT IN ('created','updated','skipped','review') THEN
      RAISE EXCEPTION 'invalid_sync_outcome' USING ERRCODE = '22023'; END IF;
    UPDATE public."IntegrationSyncItem" SET state='DONE',outcome=p_outcome,"completedAt"=clock_timestamp(),"lastError"=NULL,payload=NULL WHERE id=p_item_id;
  ELSE
    UPDATE public."IntegrationSyncItem" SET attempts=attempts+1,
      state=CASE WHEN p_error='invalid_source_row' OR attempts+1 >= 5 THEN 'FAILED' ELSE 'PENDING' END,
      "lastError"=left(p_error,120), "nextAttemptAt"=clock_timestamp()+make_interval(secs=>LEAST(300,5*(2^LEAST(attempts+1,6))::integer)) WHERE id=p_item_id;
  END IF;
  RETURN true;
END;
$function$;

CREATE FUNCTION public.settle_integration_sync_job(p_job_id text,p_claim_token uuid,p_error text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_job public."IntegrationSyncJob"%ROWTYPE; v_domains text[]; v_domain text; v_pending boolean := false;
  v_phase_failed integer := 0; v_done integer; v_created integer; v_updated integer; v_skipped integer; v_failed integer; v_review integer;
  v_next timestamptz := NULL; v_time timestamptz; v_status public."SyncJobStatus"; v_worker_failures integer;
BEGIN
  v_job := public.assert_integration_sync_claim(p_job_id,p_claim_token);
  v_domains := CASE WHEN v_job."jobType"='full' THEN ARRAY['customers','invoices','payments'] ELSE ARRAY[v_job."jobType"] END;
  v_worker_failures:=CASE WHEN p_error IS NULL THEN 0 ELSE COALESCE((v_job.checkpoint->>'workerFailures')::integer,0)+1 END;
  v_job.checkpoint:=jsonb_set(v_job.checkpoint,ARRAY['workerFailures'],to_jsonb(v_worker_failures));
  IF v_worker_failures>=5 THEN
    FOREACH v_domain IN ARRAY v_domains LOOP
      IF COALESCE(v_job.checkpoint->v_domain->>'state','LOADING')='LOADING' THEN
        v_job.checkpoint:=jsonb_set(v_job.checkpoint,ARRAY[v_domain],COALESCE(v_job.checkpoint->v_domain,'{}'::jsonb)
          ||jsonb_build_object('state','FAILED','failures',v_worker_failures,'error',left(p_error,120)));
      END IF;
    END LOOP;
    UPDATE public."IntegrationSyncItem" SET state='FAILED',"lastError"=left(p_error,120) WHERE "jobId"=p_job_id AND state='PENDING';
  END IF;
  FOREACH v_domain IN ARRAY v_domains LOOP
    IF COALESCE(v_job.checkpoint->v_domain->>'state','LOADING')='LOADING' THEN
      v_pending:=true;
      v_time:=COALESCE((v_job.checkpoint->v_domain->>'nextAttemptAt')::timestamptz,clock_timestamp());
      v_next:=LEAST(COALESCE(v_next,v_time),v_time);
    ELSIF v_job.checkpoint->v_domain->>'state'='FAILED' THEN v_phase_failed:=v_phase_failed+1; END IF;
  END LOOP;
  SELECT count(*) FILTER (WHERE state='DONE'),count(*) FILTER (WHERE outcome='created'),count(*) FILTER (WHERE outcome='updated'),
    count(*) FILTER (WHERE outcome='skipped'),count(*) FILTER (WHERE state='FAILED'),count(*) FILTER (WHERE outcome='review'),
    min("nextAttemptAt") FILTER (WHERE state='PENDING') INTO v_done,v_created,v_updated,v_skipped,v_failed,v_review,v_time
    FROM public."IntegrationSyncItem" WHERE "jobId"=p_job_id;
  IF v_time IS NOT NULL THEN v_pending:=true;v_next:=LEAST(COALESCE(v_next,v_time),v_time);END IF;
  IF p_error IS NOT NULL AND v_pending THEN
    v_next:=GREATEST(v_next,clock_timestamp()+make_interval(secs=>LEAST(300,5*(2^LEAST(v_worker_failures,6))::integer)));
  END IF;
  v_status:=CASE WHEN v_pending THEN 'PENDING'::public."SyncJobStatus"
    WHEN v_phase_failed=array_length(v_domains,1) AND v_done=0 THEN 'FAILED'::public."SyncJobStatus"
    WHEN v_phase_failed+v_failed+v_review>0 THEN 'COMPLETED_WITH_ERRORS'::public."SyncJobStatus" ELSE 'COMPLETED'::public."SyncJobStatus" END;
  UPDATE public."IntegrationSyncJob" SET status=v_status,checkpoint=v_job.checkpoint,"claimToken"=NULL,"leaseUntil"=NULL,
    "nextAttemptAt"=COALESCE(v_next,clock_timestamp()),"itemsProcessed"=v_done+v_failed,"itemsCreated"=v_created,
    "itemsUpdated"=v_updated,"itemsSkipped"=v_skipped+v_review,"itemsFailed"=v_failed+v_phase_failed,
    "finishedAt"=CASE WHEN v_pending THEN NULL ELSE CURRENT_TIMESTAMP END,
    error=CASE WHEN v_phase_failed+v_failed>0 THEN 'En eller flera delar behöver återupptas. Redan sparade resultat är bevarade.' ELSE NULL END,
    log=jsonb_build_object('phases',(SELECT COALESCE(jsonb_object_agg(key,jsonb_build_object('state',value->>'state','failures',value->'failures')),'{}'::jsonb)
      FROM jsonb_each(v_job.checkpoint) WHERE key IN ('customers','invoices','payments')),'reviewItems',v_review)
    WHERE id=p_job_id RETURNING * INTO v_job;
  IF v_status='COMPLETED' THEN
    UPDATE public."IntegrationConnection" SET "lastSyncAt"=GREATEST(COALESCE("lastSyncAt",v_job."finishedAt"),v_job."finishedAt")
      WHERE id=v_job."connectionId" AND "organizationId"=v_job."organizationId";
  END IF;
  IF NOT v_pending THEN PERFORM public.write_audit_event(v_job."organizationId",'integration_sync_finished','integration_sync_job',p_job_id,
    NULL,jsonb_build_object('status',v_status,'processed',v_done+v_failed,'failed',v_failed+v_phase_failed),'system',v_job."actorUserId",NULL); END IF;
  RETURN to_jsonb(v_job);
END;
$function$;

CREATE FUNCTION public.resume_integration_sync_job(p_organization_id text,p_job_id text,p_actor_user_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,extensions,pg_temp
AS $function$
DECLARE v_job public."IntegrationSyncJob"%ROWTYPE; v_domain text; v_phase jsonb; v_fingerprint text;
BEGIN
  PERFORM public.assert_service_role();
  IF NOT EXISTS (SELECT 1 FROM public."User" WHERE id=p_actor_user_id AND "organizationId"=p_organization_id AND "isActive") THEN
    RAISE EXCEPTION 'invalid_sync_actor' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_job FROM public."IntegrationSyncJob" WHERE id=p_job_id AND "organizationId"=p_organization_id AND managed FOR UPDATE;
  IF NOT FOUND OR v_job.status NOT IN ('FAILED','COMPLETED_WITH_ERRORS') THEN
    RAISE EXCEPTION 'sync_job_not_resumable' USING ERRCODE='PT409'; END IF;
  IF v_job."finishedAt"<clock_timestamp()-interval '30 days' OR v_job.checkpoint->>'expired'='true' THEN
    RAISE EXCEPTION 'sync_recovery_expired_start_new_job' USING ERRCODE='PT409'; END IF;
  -- Same job -> connection lock order as final settlement. The connection lock
  -- then serializes resume with enqueue before checking the active-job index.
  PERFORM 1 FROM public."IntegrationConnection" WHERE id=v_job."connectionId" AND "organizationId"=p_organization_id AND "isActive" FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'integration_unavailable' USING ERRCODE='42501'; END IF;
  IF EXISTS(SELECT 1 FROM public."IntegrationSyncJob" WHERE "connectionId"=v_job."connectionId" AND managed AND status IN ('PENDING','RUNNING')) THEN
    RAISE EXCEPTION 'sync_job_already_active' USING ERRCODE='PT409'; END IF;
  SELECT encode(digest(jsonb_build_object('provider',provider,'settings',settings)::text,'sha256'),'hex') INTO v_fingerprint
    FROM public."IntegrationConnection" WHERE id=v_job."connectionId";
  IF v_fingerprint IS DISTINCT FROM v_job.checkpoint->>'sourceFingerprint' THEN
    RAISE EXCEPTION 'sync_source_changed_start_new_job' USING ERRCODE='PT409'; END IF;
  FOR v_domain,v_phase IN SELECT key,value FROM jsonb_each(v_job.checkpoint) WHERE key IN ('customers','invoices','payments') LOOP
    IF v_phase->>'state'='FAILED' THEN v_job.checkpoint:=jsonb_set(v_job.checkpoint,ARRAY[v_domain],
      (v_phase-'error'-'nextAttemptAt')||jsonb_build_object('state','LOADING','failures',0)); END IF;
  END LOOP;
  UPDATE public."IntegrationSyncItem" SET state='PENDING',attempts=0,"lastError"=NULL,"nextAttemptAt"=clock_timestamp()
    WHERE "jobId"=p_job_id AND state='FAILED';
  v_job.checkpoint:=jsonb_set(v_job.checkpoint,ARRAY['workerFailures'],'0'::jsonb);
  UPDATE public."IntegrationSyncJob" SET status='PENDING',checkpoint=v_job.checkpoint,error=NULL,"finishedAt"=NULL,
    "claimToken"=NULL,"leaseUntil"=NULL,"nextAttemptAt"=clock_timestamp() WHERE id=p_job_id RETURNING * INTO v_job;
  PERFORM public.write_audit_event(p_organization_id,'integration_sync_resumed','integration_sync_job',p_job_id,NULL,NULL,'user',p_actor_user_id,NULL);
  RETURN to_jsonb(v_job);
END;
$function$;

REVOKE ALL ON FUNCTION public.enqueue_integration_sync_job(text,text,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.claim_integration_sync_job(text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.assert_integration_sync_claim(text,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.append_integration_sync_page(text,uuid,text,text,text,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.fail_integration_sync_phase(text,uuid,text,text,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.execute_integration_sync_command(text,uuid,text,text,text,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.finish_integration_sync_item(text,uuid,text,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.settle_integration_sync_job(text,uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.resume_integration_sync_job(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_integration_sync_job(text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_integration_sync_job(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.assert_integration_sync_claim(text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.append_integration_sync_page(text,uuid,text,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_integration_sync_phase(text,uuid,text,text,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.execute_integration_sync_command(text,uuid,text,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_integration_sync_item(text,uuid,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_integration_sync_job(text,uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.resume_integration_sync_job(text,text,text) TO service_role;

COMMIT;
