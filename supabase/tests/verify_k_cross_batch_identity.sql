BEGIN;
DO $test$
DECLARE
  v_org text := gen_random_uuid()::text;
  v_actor text := gen_random_uuid()::text;
  v_auth uuid := gen_random_uuid();
  v_rows jsonb;
  v_preview jsonb;
  v_job jsonb;
  v_contacts jsonb; v_decisions jsonb; key_name text; reason text;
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
  INSERT INTO public."RolePermission" ("roleId",permission) VALUES (v_actor || '-role','imports:contacts');
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city)
    SELECT v_org||'-u-'||n,v_org,v_org||'-property',n::text,'APARTMENT','Test','Test' FROM generate_series(1,51)n;
  FOREACH key_name IN ARRAY ARRAY['email','externalCustomerId'] LOOP
    SELECT jsonb_agg(jsonb_build_object('firstName',CASE WHEN n=51 THEN 'Other' ELSE 'Test' END,'lastName','Synthetic',
      'email',v_org||'-'||CASE WHEN n=51 AND key_name='email' THEN 1 ELSE n END||'@example.invalid',
      'externalCustomerId',CASE WHEN n=51 AND key_name='externalCustomerId' THEN '1' ELSE n::text END,
      'externalSystem','qa') ORDER BY n) INTO v_contacts FROM generate_series(1,51)n;
    -- The contact RPC independently finds both conflicts even in different blocks.
    IF public.import_contacts_only(v_org,v_actor,v_contacts,NULL)->'conflicts' IS DISTINCT FROM '[1,51]'::jsonb
      OR public.import_contacts_only(v_org,v_actor,v_contacts,repeat('0',64))->'conflicts' IS DISTINCT FROM '[1,51]'::jsonb
      OR EXISTS(SELECT FROM public."Person" WHERE "organizationId"=v_org)
      OR EXISTS(SELECT FROM public."ImportJob" WHERE "organizationId"=v_org)
      THEN RAISE EXCEPTION 'K22/K44 contact conflict or writes: %',key_name; END IF;
    -- For contracts, the app performs grouping. Test the SQL half using the
    -- same inputError contract as prepareTenantImportRows (see tests/k-import.test.ts).
    reason := CASE WHEN key_name='email' THEN 'Delad e-post' ELSE 'Samma externa kund-ID' END || ' kräver granskning. Datarader 1, 51.';
    SELECT jsonb_agg(item||jsonb_build_object('rent',5000,'contractStartDate',current_date::text,'unitNumber',n::text,
      'inputError',CASE WHEN n IN (1,51) THEN reason END) ORDER BY n)
      INTO v_rows FROM jsonb_array_elements(v_contacts) WITH ORDINALITY AS r(item,n);
    BEGIN
      v_preview:=public.preview_tenant_import_rows(v_org,v_actor,v_rows);
      IF v_preview->0->>'status' IS DISTINCT FROM 'error' OR v_preview->50->>'status' IS DISTINCT FROM 'error'
        OR v_preview->0->>'message' IS DISTINCT FROM reason OR v_preview->50->>'message' IS DISTINCT FROM reason
        OR EXISTS(SELECT FROM public."Contract" WHERE "organizationId"=v_org)
        THEN RAISE EXCEPTION 'K22/K44 preview: %',key_name; END IF;
      SELECT jsonb_agg(coalesce(r->>'decision','error') ORDER BY n) INTO v_decisions FROM jsonb_array_elements(v_preview) WITH ORDINALITY AS t(r,n);
      v_job:=public.tenant_import_job_command(v_org,v_actor,'prepare',NULL,jsonb_build_object('rows',v_rows,'decisions',v_decisions),0,repeat('a',64));
      v_job:=public.tenant_import_job_command(v_org,v_actor,'batch',v_job->>'id',NULL,0);
      IF v_job->>'processedRows' IS DISTINCT FROM '50' OR v_job->>'successRows' IS DISTINCT FROM '49'
        OR EXISTS(SELECT FROM public."Contract" WHERE "organizationId"=v_org AND "unitId"=v_org||'-u-1')
        THEN RAISE EXCEPTION 'K22/K44 first checkpoint: %',key_name; END IF;
      v_job:=public.tenant_import_job_command(v_org,v_actor,'batch',v_job->>'id',NULL,50);
      IF v_job->>'successRows' IS DISTINCT FROM '49' OR v_job->>'errorRows' IS DISTINCT FROM '2'
        OR v_job#>>'{rowResults,0,status}' IS DISTINCT FROM 'error' OR v_job#>>'{rowResults,50,status}' IS DISTINCT FROM 'error'
        OR (SELECT count(*) FROM public."Contract" WHERE "organizationId"=v_org)<>49
        OR EXISTS(SELECT FROM public."Contract" WHERE "organizationId"=v_org AND "unitId" IN (v_org||'-u-1',v_org||'-u-51'))
        OR EXISTS(SELECT FROM public."OutboxEvent" WHERE "organizationId"=v_org)
        THEN RAISE EXCEPTION 'K22/K44 second checkpoint: %',key_name; END IF;
      RAISE EXCEPTION 'undo synthetic batch' USING ERRCODE='PT499';
    EXCEPTION WHEN SQLSTATE 'PT499' THEN NULL; END;
  END LOOP;
END;
$test$;
ROLLBACK;
