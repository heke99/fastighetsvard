BEGIN;
DO $test$
DECLARE
  v_org text := gen_random_uuid()::text;
  v_actor text := gen_random_uuid()::text;
  v_auth uuid := gen_random_uuid();
  v_rows jsonb;
  v_preview jsonb;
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
  INSERT INTO public."Property" (id,"organizationId",name,address,city) VALUES (v_org || '-property',v_org,'Synthetic','Testgatan','Teststad');

  INSERT INTO public."RolePermission" ("roleId",permission) VALUES (v_actor || '-role','persons:update');
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city)
    SELECT v_org||i,v_org,v_org||'-property',i::text,'APARTMENT','Testgatan','Teststad' FROM generate_series(1,2) i;
  SELECT jsonb_agg(jsonb_build_object(
    'firstName','Test','lastName','Synthetic','unitNumber',i::text,'contractStartDate',CURRENT_DATE::text,
    'rent',8500,'email',v_org||i||'@example.invalid') ORDER BY i) INTO v_rows FROM generate_series(1,3) i;
  v_preview := public.preview_tenant_import_rows(v_org,v_actor,v_rows);
  v_job := public.tenant_import_job_command(v_org,v_actor,'prepare',NULL,
    jsonb_build_object('rows',v_rows,'decisions',jsonb_build_array(v_preview->0->>'decision',v_preview->1->>'decision','error')),0,repeat('a',64));
  INSERT INTO public."Person" (id,"organizationId","firstName","lastName",email) VALUES
    (v_org||'person',v_org,'Test','Synthetic',v_org||'1@example.invalid');
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city)
    VALUES (v_org||'3',v_org,v_org||'-property','3','APARTMENT','Testgatan','Teststad');
  v_job := public.tenant_import_job_command(v_org,v_actor,'batch',v_job->>'id',NULL,0);
  IF v_job->>'successRows' IS DISTINCT FROM '1' OR v_job->'rowResults'->0->>'status' IS DISTINCT FROM 'error'
    OR v_job->'rowResults'->2->>'status' IS DISTINCT FROM 'error' THEN RAISE EXCEPTION 'changed_review'; END IF;
  BEGIN
    PERFORM public.review_tenant_import_source(v_org,v_actor,v_job->>'id',v_rows,repeat('a',64),1,gen_random_uuid());
    RAISE EXCEPTION 'retry_bypassed_review';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  v_preview := public.preview_tenant_import_rows(v_org,v_actor,v_rows);
  v_job := public.review_tenant_import_source(v_org,v_actor,v_job->>'id',
    jsonb_build_object('rows',v_rows,'decision',v_preview->2->>'decision'),repeat('a',64),3,gen_random_uuid());
  IF v_job->>'successRows' IS DISTINCT FROM '2' OR (SELECT count(*) FROM public."Contract" WHERE "organizationId"=v_org)<>2
    THEN RAISE EXCEPTION 'error_review'; END IF;
  INSERT INTO public."Person" (id,"organizationId","firstName","lastName") VALUES (v_org||'co',v_org,'Co','Synthetic');
  INSERT INTO public."ContractParty" ("contractId","personId",role)
    VALUES (v_job->'rowResults'->1->>'contractId',v_org||'co','CO_TENANT');
  INSERT INTO public."Invitation" ("organizationId","personId",email,"tokenHash","expiresAt")
    VALUES (v_org,v_org||'co',v_org||'previous@example.invalid',v_org,now()+interval '1 day');
  IF public.confirm_missing_tenant_email(v_org,v_actor,v_org||'co',v_org||'co@example.invalid') THEN
    RAISE EXCEPTION 'pending_link_bypassed'; END IF;
  UPDATE public."Invitation" SET "revokedAt"=now() WHERE "organizationId"=v_org AND "personId"=v_org||'co';
  IF NOT public.confirm_missing_tenant_email(v_org,v_actor,v_org||'co',v_org||'co@example.invalid') THEN
    RAISE EXCEPTION 'co_tenant_email_missing'; END IF;
  IF EXISTS (SELECT 1 FROM public."PersonRole" WHERE "personId"=v_org||'co') THEN RAISE EXCEPTION 'unexpected_role'; END IF;
END;
$test$;
ROLLBACK;
