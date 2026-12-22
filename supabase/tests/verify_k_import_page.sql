BEGIN;
DO $test$
DECLARE
  v_org text := gen_random_uuid()::text;
  v_actor text := gen_random_uuid()::text;
  v_auth uuid := gen_random_uuid();
  v_rows jsonb;
  v_paused jsonb;
  v_saved jsonb; selected text; oldest text;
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
  FOR i IN 1..11 LOOP
    v_rows:=jsonb_build_array(jsonb_build_object('firstName','Test','lastName','Test','rent',5000,'unitNumber','missing-'||i,'contractStartDate',current_date::text));
    v_job:=public.tenant_import_job_command(v_org,v_actor,'prepare',NULL,v_rows);
    v_paused:=public.tenant_import_job_command(v_org,v_actor,'pause',v_job->>'id',NULL,0);
    IF v_paused->>'pausedAt' IS NULL THEN RAISE EXCEPTION 'K47 pause'; END IF;
  END LOOP;
  -- Deterministic expiry order without changing a real job.
  SELECT id INTO oldest FROM public."ImportJob" WHERE "organizationId"=v_org ORDER BY "sourceExpiresAt", "createdAt" DESC, id LIMIT 1 OFFSET 10;
  IF oldest IS NULL THEN RAISE EXCEPTION 'K47 missing 11th'; END IF;
  SELECT id INTO selected FROM public."ImportJob" WHERE "organizationId"=v_org AND "importType"='tenants'
    AND status='RUNNING' AND "pausedAt" IS NOT NULL ORDER BY "finishedAt" DESC NULLS FIRST,
      "sourceExpiresAt" NULLS LAST,"createdAt" DESC,id LIMIT 10 OFFSET 10;
  IF selected IS DISTINCT FROM oldest THEN RAISE EXCEPTION 'K47 page 2 missing'; END IF;
  v_paused:=public.tenant_import_job_command(v_org,v_actor,'read',selected);
  IF v_paused->>'id' IS DISTINCT FROM selected OR v_paused->>'pausedAt' IS NULL THEN RAISE EXCEPTION 'K47 direct read'; END IF;
  v_saved:=public.tenant_import_job_command(v_org,v_actor,'resume',selected,jsonb_build_object('pausedAt',v_paused->>'pausedAt'),0);
  IF v_saved->>'pausedAt' IS NOT NULL OR v_saved->>'id' IS DISTINCT FROM selected
     OR (SELECT count(*) FROM public."ImportJob" WHERE "organizationId"=v_org AND "pausedAt" IS NOT NULL)<>10
     OR EXISTS(SELECT FROM public."Contract" WHERE "organizationId"=v_org)
     OR EXISTS(SELECT FROM public."OutboxEvent" WHERE "organizationId"=v_org) THEN RAISE EXCEPTION 'K47 resume collateral effect'; END IF;
END;
$test$;
ROLLBACK;
