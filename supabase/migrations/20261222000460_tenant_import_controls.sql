BEGIN;

ALTER TABLE public."ImportJob" ADD COLUMN "pausedAt" timestamptz;

-- Apply controls inside the existing authorization and row lock. Retain the
-- exact group evaluator, source hashes and checkpoint replay path from 353.
DO $change$
DECLARE
  prior text := pg_get_functiondef('public.tenant_import_job_command(text,text,text,text,jsonb,integer,text)'::regprocedure);
  batch text := $s$IF p_command = 'batch' AND v_job.status = 'RUNNING' THEN$s$;
  commands text := $s$'prepare','batch','read','cancel'$s$;
  receipt text := $s$jsonb_build_object('processedRows', v_offset, 'complete',$s$;
  finished text := $s$"sourceExpiresAt" = NULL, "finishedAt" = clock_timestamp()$s$;
BEGIN
  IF position(batch IN prior)=0 OR position(commands IN prior)=0 OR position(receipt IN prior)=0
    OR position(finished IN prior)=0 OR position('apply_contract_group' IN prior)=0 THEN
    RAISE EXCEPTION 'unexpected_tenant_import_command_version';
  END IF;
  prior := replace(prior, commands, commands || $s$,'pause','resume','stop','delete_source'$s$);
  prior := replace(prior, receipt, $s$jsonb_build_object('retainedUntil',v_job."sourceExpiresAt",'processedRows', v_offset, 'complete',$s$);
  prior := replace(prior, finished, $s$"sourceExpiresAt" = NULL, "pausedAt"=NULL, "finishedAt"=COALESCE("finishedAt",clock_timestamp())$s$);
  prior := replace(prior, batch, $controls$
  IF p_command IN ('pause','resume','stop','delete_source') AND v_job."sourceRows" IS NOT NULL THEN
    -- A pause can arrive immediately after the in-flight block. Any irreversible
    -- action must still describe the exact checkpoint seen by the operator.
    IF p_command <> 'pause' AND p_expected_offset IS DISTINCT FROM v_offset THEN
      RAISE EXCEPTION 'import_offset_changed' USING ERRCODE='PT409';
    END IF;
    IF p_command='pause' AND v_job.status='RUNNING' AND v_job."pausedAt" IS NULL THEN
      UPDATE public."ImportJob" SET "pausedAt"=clock_timestamp() WHERE id=v_job.id RETURNING * INTO v_job;
    ELSIF p_command='resume' AND v_job.status='RUNNING' AND v_job."pausedAt" IS NOT NULL THEN
      IF v_job."pausedAt" IS DISTINCT FROM (p_rows->>'pausedAt')::timestamptz THEN
        RAISE EXCEPTION 'import_offset_changed' USING ERRCODE='PT409';
      END IF;
      UPDATE public."ImportJob" SET "pausedAt"=NULL WHERE id=v_job.id RETURNING * INTO v_job;
    ELSIF p_command='stop' AND v_job.status='RUNNING' THEN
      UPDATE public."ImportJob" SET "pausedAt"=NULL,status='FAILED',"finishReason"='operator',"finishedAt"=clock_timestamp()
        WHERE id=v_job.id RETURNING * INTO v_job;
    ELSIF p_command='delete_source' AND v_job.status='FAILED' THEN
      UPDATE public."ImportJob" SET "sourceRows"=NULL,"sourceExpiresAt"=NULL WHERE id=v_job.id RETURNING * INTO v_job;
    ELSIF p_command='delete_source' THEN
      RAISE EXCEPTION 'import_offset_changed' USING ERRCODE='PT409';
    ELSE
      p_command := 'read';
    END IF;
    IF p_command <> 'read' THEN
      PERFORM public.write_audit_event(p_organization_id,'tenant_import_'||p_command,'import_job',v_job.id,
        NULL,jsonb_build_object('processedRows',v_offset),'user',p_actor_user_id,NULL);
    END IF;
  END IF;
  IF p_command = 'batch' AND v_job.status = 'RUNNING' AND v_job."pausedAt" IS NULL THEN$controls$);
  EXECUTE prior;
END;
$change$;

CREATE OR REPLACE FUNCTION public.purge_expired_tenant_import_sources(p_limit integer DEFAULT 100)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_count integer;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'service_role_required' USING ERRCODE = '42501'; END IF;
  WITH candidates AS (SELECT id FROM public."ImportJob" WHERE "sourceRows" IS NOT NULL AND "sourceExpiresAt" <= clock_timestamp()
    ORDER BY "sourceExpiresAt", id FOR UPDATE SKIP LOCKED LIMIT GREATEST(1, LEAST(COALESCE(p_limit,100),1000)))
  UPDATE public."ImportJob" j SET "sourceRows"=NULL,"sourceExpiresAt"=NULL,"pausedAt"=NULL,status='FAILED',
    "finishedAt"=COALESCE(j."finishedAt",clock_timestamp()) FROM candidates c WHERE j.id=c.id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

COMMIT;
