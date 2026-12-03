BEGIN;

CREATE FUNCTION public.claim_integration_sync_job(
  p_organization_id text, p_job_id text, p_report_discarded boolean
)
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
  SELECT encode(digest(jsonb_build_object('provider',provider,'settings',settings)::text,'sha256'),'hex') INTO v_fingerprint
    FROM public."IntegrationConnection"
    WHERE id=v_job."connectionId" AND "organizationId"=v_job."organizationId" AND "isActive";
  IF NOT FOUND THEN
    UPDATE public."IntegrationSyncJob" SET status='FAILED',"finishedAt"=CURRENT_TIMESTAMP,
      "claimToken"=NULL,"leaseUntil"=NULL,error='Anslutningen är inaktiv. Aktivera den före återupptagning.' WHERE id=v_job.id;
    RETURN CASE WHEN p_report_discarded THEN '{"discarded":true}'::jsonb END;
  END IF;
  IF v_fingerprint IS DISTINCT FROM v_job.checkpoint->>'sourceFingerprint' THEN
    UPDATE public."IntegrationSyncJob" SET status='FAILED',"finishedAt"=CURRENT_TIMESTAMP,"claimToken"=NULL,"leaseUntil"=NULL,
      error='Anslutningens datakälla har ändrats. Starta en ny synkronisering.' WHERE id=v_job.id;
    RETURN CASE WHEN p_report_discarded THEN '{"discarded":true}'::jsonb END;
  END IF;
  UPDATE public."IntegrationSyncJob" SET status = 'RUNNING', "claimToken" = gen_random_uuid(),
    "leaseUntil" = clock_timestamp() + interval '90 seconds', "workerAttempts" = "workerAttempts" + 1,
    "startedAt" = COALESCE("startedAt",CURRENT_TIMESTAMP), "finishedAt" = NULL
    WHERE id = v_job.id RETURNING * INTO v_job;
  RETURN to_jsonb(v_job);
END;
$function$;
REVOKE ALL ON FUNCTION public.claim_integration_sync_job(text,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_integration_sync_job(text,text,boolean) TO service_role;

-- Keep the existing claim response for workers deployed before the new signal.
CREATE OR REPLACE FUNCTION public.claim_integration_sync_job(p_organization_id text DEFAULT NULL, p_job_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT public.claim_integration_sync_job(p_organization_id,p_job_id,false)
$function$;

COMMIT;
