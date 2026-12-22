BEGIN;
DO $test$
DECLARE
  v_org text := gen_random_uuid()::text;
  v_actor text := gen_random_uuid()::text;
  v_auth uuid := gen_random_uuid();
  v_rows jsonb;
  v_preview jsonb;
  v_job jsonb;
  v_before jsonb; v_retry jsonb; v_new jsonb; v_attempt uuid := gen_random_uuid(); v_today date := (now() AT TIME ZONE 'Europe/Stockholm')::date; v_payload jsonb;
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
  INSERT INTO public."Property" (id,"organizationId",name,address,city) VALUES (v_org || '-property',v_org,'Synthetic','Testgatan','Teststad');

  INSERT INTO public."RolePermission" ("roleId",permission) VALUES (v_actor || '-role','persons:update');
  INSERT INTO public."Person" (id,"organizationId","firstName","lastName","personalNumber") VALUES (v_org||'-person',v_org,'Test','Synthetic','19600101-0001');
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city)
    SELECT v_org||i,v_org,v_org||'-property',i::text,'APARTMENT','Testgatan','Teststad' FROM generate_series(1,2) i;
  SELECT jsonb_agg(jsonb_build_object(
    'firstName','Test','lastName','Synthetic','unitNumber',case when i=3 then 'X999' else i::text end,
    'contractStartDate',(v_today+case when i=2 then 90 else 0 end)::text,
    'rent',8500,'email',v_org||i||'@example.invalid') ||
    case when i=1 then jsonb_build_object('personalNumber','196001010001') else '{}'::jsonb end ORDER BY i) INTO v_rows FROM generate_series(1,3) i;
  v_preview := public.preview_tenant_import_rows(v_org,v_actor,v_rows);
  v_payload := jsonb_build_object('rows',v_rows,'decisions',jsonb_build_array(v_preview->0->>'decision',v_preview->1->>'decision','error'));
  v_job := public.tenant_import_job_command(v_org,v_actor,'prepare',NULL,v_payload,0,repeat('a',64));
  v_job := public.tenant_import_job_command(v_org,v_actor,'batch',v_job->>'id',NULL,0);
  IF v_job->>'successRows' IS DISTINCT FROM '2' OR v_job->'rowResults'->2->>'status' IS DISTINCT FROM 'error'
    THEN RAISE EXCEPTION 'expected two contracts %',v_job->'rowResults'; END IF;
  v_before := v_job->'rowResults';
  IF v_before->0->>'personId' IS DISTINCT FROM v_org||'-person' OR v_before->0->>'message' IS DISTINCT FROM 'Avtal skapat. E-post behöver bekräftas.'
    OR NOT EXISTS (SELECT FROM public."Person" WHERE id=v_org||'-person' AND email IS NULL)
    OR EXISTS (SELECT FROM public."Invitation" WHERE "organizationId"=v_org)
    OR EXISTS (SELECT FROM public."User" WHERE "organizationId"=v_org AND id<>v_actor)
    OR EXISTS (SELECT FROM public."OutboxEvent" WHERE "organizationId"=v_org)
    THEN RAISE EXCEPTION 'K27 follow up %',v_before->0; END IF;
  IF NOT public.confirm_missing_tenant_email(v_org,v_actor,v_org||'-person',v_rows->0->>'email')
    OR EXISTS (SELECT FROM public."Invitation" WHERE "organizationId"=v_org)
    THEN RAISE EXCEPTION 'K27 no manual follow up'; END IF;
  IF NOT EXISTS (SELECT FROM public."Person" WHERE id=v_org||'-person' AND email=v_rows->0->>'email') OR EXISTS (SELECT FROM public."Invitation" WHERE "organizationId"=v_org)
    THEN RAISE EXCEPTION 'K27 manual confirmation'; END IF;
  UPDATE public."Role" SET slug='superadmin',"isSystem"=true WHERE id=v_actor||'-role';
  INSERT INTO public."RolePermission" ("roleId",permission) VALUES (v_actor || '-role','*');
  EXECUTE 'SET LOCAL ROLE service_role';
  IF (SELECT count(*) FROM jsonb_array_elements(public.read_mail_trial_audience(v_org,v_actor,NULL)) r
        WHERE r->'imports' ? (v_job->>'id') AND r->>'id'=v_org||'-person')<>1
    THEN RAISE EXCEPTION 'K10 missing successful row from partially completed job'; END IF;
  EXECUTE 'RESET ROLE';
  DELETE FROM public."RolePermission" WHERE "roleId"=v_actor||'-role' AND permission='*';
  UPDATE public."Role" SET slug='import-operator',"isSystem"=false WHERE id=v_actor||'-role';
  RAISE NOTICE 'K27 passed, existing match blank email, no account, invitation or automatic address change, confirmation separate.';
  IF NOT EXISTS (SELECT FROM public."Contract" c JOIN public."ContractParty" p ON p."contractId"=c.id
      WHERE c.id=v_before->1->>'contractId' AND c."activatedAt" IS NULL AND p."signedAt" IS NULL AND p."signatureMethod" IS NULL
      AND c."startDate"::date=v_today+90 AND NOT public.current_tenancy(c))
      OR NOT EXISTS (SELECT FROM public.api_tenant_catalog WHERE id=v_before->1->>'personId' AND NOT "hasActiveContract")
    THEN RAISE EXCEPTION 'K46 premature activation'; END IF;
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city)
    VALUES (v_org||'3',v_org,v_org||'-property','X999','APARTMENT','Testgatan','Teststad');
  v_retry := public.tenant_import_job_command(v_org,v_actor,'prepare',NULL,v_payload,0,repeat('a',64));
  IF v_retry->>'id' IS DISTINCT FROM v_job->>'id' OR v_retry->'rowResults' IS DISTINCT FROM v_before THEN RAISE EXCEPTION 'K43 restore'; END IF;
  v_preview := public.preview_tenant_import_rows(v_org,v_actor,v_rows);
  v_new := jsonb_build_object('rows',v_rows,'decision',v_preview->2->>'decision');
  v_job := public.review_tenant_import_source(v_org,v_actor,v_job->>'id',v_new,repeat('a',64),3,v_attempt);
  v_retry := public.review_tenant_import_source(v_org,v_actor,v_job->>'id',v_new,repeat('a',64),3,v_attempt);
  IF v_retry->'rowResults' IS DISTINCT FROM v_job->'rowResults' THEN RAISE EXCEPTION 'K43 replay'; END IF;
  v_retry := public.review_tenant_import_source(v_org,v_actor,v_job->>'id',v_new,repeat('a',64),3,gen_random_uuid());
  IF v_retry->'rowResults' IS DISTINCT FROM v_job->'rowResults' OR v_job->>'successRows' IS DISTINCT FROM '3'
    OR v_job->>'errorRows' IS DISTINCT FROM '0' OR v_job->>'status' IS DISTINCT FROM 'COMPLETED'
    OR v_job->'rowResults'->0 IS DISTINCT FROM v_before->0 OR v_job->'rowResults'->1 IS DISTINCT FROM v_before->1
    OR v_job->'rowResults'->2->>'rowId' IS DISTINCT FROM v_before->2->>'rowId'
    OR (SELECT count(*) FROM public."Contract" WHERE "organizationId"=v_org)<>3
    OR (SELECT count(*) FROM public."Person" WHERE "organizationId"=v_org)<>3
    THEN RAISE EXCEPTION 'K43 unexpected new attempt'; END IF;
  RAISE NOTICE 'K43 passed, old successful receipts preserved, corrected X999 reviewed, identical and new attempt replayed once.';
  UPDATE public."Role" SET slug='superadmin',"isSystem"=true WHERE id=v_actor||'-role';
  INSERT INTO public."RolePermission" ("roleId",permission) VALUES (v_actor || '-role','*');
  EXECUTE 'SET LOCAL ROLE service_role';
  IF public.read_mail_trial_audience(v_org,v_actor,v_before->1->>'personId') IS DISTINCT FROM '[]'::jsonb
    OR jsonb_array_length(public.read_mail_trial_audience(v_org,v_actor,NULL)) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'K46 audience'; END IF;
  EXECUTE 'RESET ROLE';
  UPDATE public."Contract" SET "startDate"=v_today WHERE id=v_before->1->>'contractId';
  EXECUTE 'SET LOCAL ROLE service_role';
  IF jsonb_array_length(public.read_mail_trial_audience(v_org,v_actor,NULL)) IS DISTINCT FROM 3 THEN RAISE EXCEPTION 'K46 start'; END IF;
  EXECUTE 'RESET ROLE';
  IF (SELECT count(*) FROM jsonb_array_elements(public.read_mail_trial_audience(v_org,v_actor,NULL)) r
      WHERE r->'imports'=jsonb_build_array(v_job->>'id'))<>3
    THEN RAISE EXCEPTION 'K10 replay membership'; END IF;
  RAISE NOTICE 'K46 passed, 90 days ahead no signature or activation, no active tenancy in catalog, 2 vs 3 on simulated start day.';
END;
$test$;
ROLLBACK;
