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
    SELECT v_org||i,v_org,v_org||'-property',i::text,'APARTMENT','Testgatan','Teststad' FROM generate_series(1,51) i;
  SELECT jsonb_agg(jsonb_build_object(
    'firstName','Test','lastName','Synthetic '||i,'unitNumber',least(i,50)::text,'contractStartDate',CURRENT_DATE::text,
    'rent',8500,'email',v_org||i||'@example.invalid','contractNumber',CASE WHEN i>=50 THEN 'family' WHEN i=2
      THEN 'HK-'||extract(year FROM CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::int||'-000001' ELSE '' END)
    ||CASE WHEN i=50 THEN '{"partyRole":"TENANT","partyCount":2}'::jsonb WHEN i=51 THEN '{"partyRole":"CO_TENANT"}'::jsonb
      ELSE '{}'::jsonb END ORDER BY i) INTO v_rows FROM generate_series(1,51) i;
  v_preview := public.preview_tenant_import_rows(v_org,v_actor,jsonb_set(v_rows,'{50,rent}','8400'));
  IF v_preview->49->>'status' IS DISTINCT FROM 'error' OR v_preview->50->>'status' IS DISTINCT FROM 'error' THEN
    RAISE EXCEPTION 'K04 mismatched terms must hold both parties'; END IF;
  v_preview := public.preview_tenant_import_rows(v_org,v_actor,v_rows);
  IF (SELECT count(*) FROM jsonb_array_elements(v_preview) p WHERE p->>'status'='created')<>51 THEN
    RAISE EXCEPTION 'K04 valid preview failed %',v_preview->50; END IF;
  v_job := public.tenant_import_job_command(v_org,v_actor,'prepare',NULL,
    jsonb_build_object('rows',v_rows,'decisions',(SELECT jsonb_agg(p->>'decision' ORDER BY n)
      FROM jsonb_array_elements(v_preview) WITH ORDINALITY AS x(p,n))),0,repeat('a',64));
  v_job := public.tenant_import_job_command(v_org,v_actor,'batch',v_job->>'id',NULL,0);
  IF v_job->>'successRows' IS DISTINCT FROM '49' OR EXISTS (SELECT FROM public."Contract"
    WHERE "organizationId"=v_org AND "contractNumber"='family') THEN RAISE EXCEPTION 'K04 split or K42 number conflict'; END IF;
  BEGIN
    INSERT INTO public."Person" ("organizationId","firstName","lastName",email) VALUES(v_org,'Test','Synthetic 51',v_org||'51@example.invalid');
    v_job := public.tenant_import_job_command(v_org,v_actor,'batch',v_job->>'id',NULL,49);
    IF v_job->>'errorRows' IS DISTINCT FROM '2' OR EXISTS (SELECT FROM public."Contract" WHERE "organizationId"=v_org
      AND "contractNumber"='family') OR EXISTS (SELECT FROM public."Person" WHERE email=v_org||'50@example.invalid')
      THEN RAISE EXCEPTION 'K04 partial group write'; END IF;
    RAISE EXCEPTION 'undo fixture' USING ERRCODE='PT499';
  EXCEPTION WHEN SQLSTATE 'PT499' THEN NULL; END;
  v_job := public.tenant_import_job_command(v_org,v_actor,'batch',v_job->>'id',NULL,49);
  IF v_job->>'successRows' IS DISTINCT FROM '51'
    OR v_job->'rowResults'->49->>'contractId' IS DISTINCT FROM v_job->'rowResults'->50->>'contractId'
    OR v_job->'rowResults'->49->>'personId' IS NOT DISTINCT FROM v_job->'rowResults'->50->>'personId'
    OR (SELECT COUNT(*) FROM public."Contract" WHERE "organizationId"=v_org)<>50
    OR (SELECT count(DISTINCT role) FROM public."ContractParty" WHERE "contractId"=v_job->'rowResults'->49->>'contractId'
      AND role IN ('TENANT','CO_TENANT'))<>2
    OR public.tenant_import_job_command(v_org,v_actor,'batch',v_job->>'id',NULL,49) IS DISTINCT FROM v_job
    THEN RAISE EXCEPTION 'K04 wrong party receipts %',v_job->'rowResults'->49; END IF;
END;
$test$;
ROLLBACK;
