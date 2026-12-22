BEGIN;
DO $test$
DECLARE
  v_org text := gen_random_uuid()::text;
  v_actor text := gen_random_uuid()::text;
  v_auth uuid := gen_random_uuid();
  v_rows jsonb;
  v_paused jsonb;
  v_saved jsonb;
  v_job jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  INSERT INTO public."Organization" (id,name,"legalName") VALUES (v_org,'Synthetic import','Synthetic import');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES (v_org,'Synthetic import',v_org,'Synthetic import',true);
  INSERT INTO auth.users (id,email,raw_user_meta_data) VALUES (v_auth,v_auth::text || '@example.invalid','{"claim_mode":"invitation"}');
  INSERT INTO public."User" (id,"authUserId","organizationId",email,"emailVerifiedAt") VALUES (v_actor,v_auth,v_org,v_auth::text || '@example.invalid',now());
  INSERT INTO public."Role" (id,"organizationId",name,slug) VALUES (v_actor || '-role',v_org,'Import operator','import-operator');
  INSERT INTO public."RolePermission" ("roleId",permission) VALUES (v_actor || '-role','imports:create');
  INSERT INTO public."UserRole" ("userId","roleId") VALUES (v_actor,v_actor || '-role');
  SELECT jsonb_agg(jsonb_build_object('firstName','Test','lastName','Test','rent',5000,
    'unitNumber','missing-'||n,'contractStartDate','2026-01-01')) INTO v_rows FROM generate_series(1,51)n;
  v_job := public.tenant_import_job_command(v_org,v_actor,'prepare',NULL,v_rows);
  v_job := public.tenant_import_job_command(v_org,v_actor,'batch',v_job->>'id',NULL,0);
  IF v_job->>'processedRows' IS DISTINCT FROM '50' THEN RAISE EXCEPTION 'missing_checkpoint'; END IF;
  v_paused:=public.tenant_import_job_command(v_org,v_actor,'pause',v_job->>'id',NULL,0);
  IF v_paused->>'pausedAt' IS NULL OR v_paused->>'retainedUntil' IS DISTINCT FROM v_job->>'retainedUntil'
    OR public.tenant_import_job_command(v_org,v_actor,'batch',v_job->>'id',NULL,50) IS DISTINCT FROM v_paused
    THEN RAISE EXCEPTION 'pause_failed'; END IF;
  BEGIN
    PERFORM public.tenant_import_job_command(v_org,v_actor,'delete_source',v_job->>'id',NULL,50);
    RAISE EXCEPTION 'unfinished_deletion';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.tenant_import_job_command(v_org,v_actor,'stop',v_job->>'id',NULL,0);
    RAISE EXCEPTION 'stale_stop';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  v_job:=public.tenant_import_job_command(v_org,v_actor,'resume',v_job->>'id',jsonb_build_object('pausedAt',v_paused->>'pausedAt'),50);
  IF v_job->>'pausedAt' IS NOT NULL THEN RAISE EXCEPTION 'resume_failed'; END IF;
  v_saved:=public.tenant_import_job_command(v_org,v_actor,'stop',v_job->>'id',NULL,50);
  IF v_saved->>'retainedUntil' IS NULL OR v_saved->>'finishReason' IS DISTINCT FROM 'operator'
    OR v_saved->'rowResults' IS DISTINCT FROM v_paused->'rowResults' THEN RAISE EXCEPTION 'stop_failed'; END IF;
  v_job:=public.tenant_import_job_command(v_org,v_actor,'delete_source',v_job->>'id',NULL,50);
  IF v_job->>'retainedUntil' IS NOT NULL OR v_job->>'finishedAt' IS DISTINCT FROM v_saved->>'finishedAt'
    OR v_job->'rowResults' IS DISTINCT FROM v_paused->'rowResults'
    OR public.tenant_import_job_command(v_org,v_actor,'delete_source',v_job->>'id',NULL,50) IS DISTINCT FROM v_job
    OR EXISTS(SELECT FROM public."ImportJob" WHERE id=v_job->>'id' AND "sourceRows" IS NOT NULL)
    THEN RAISE EXCEPTION 'source_delete_failed'; END IF;
  v_job := public.tenant_import_job_command(v_org,v_actor,'prepare',NULL,v_rows);
  v_saved:=public.tenant_import_job_command(v_org,v_actor,'stop',v_job->>'id',NULL,0);
  UPDATE public."ImportJob" SET "sourceExpiresAt"=clock_timestamp()-interval '1 second' WHERE id=v_job->>'id';
  PERFORM public.purge_expired_tenant_import_sources();
  v_job:=public.tenant_import_job_command(v_org,v_actor,'read',v_job->>'id');
  IF v_job->>'retainedUntil' IS NOT NULL OR v_job->>'finishReason' IS DISTINCT FROM 'operator'
   OR v_job->>'finishedAt' IS DISTINCT FROM v_saved->>'finishedAt' THEN RAISE EXCEPTION 'expiry_changed_stop'; END IF;
END;
$test$;
ROLLBACK;
