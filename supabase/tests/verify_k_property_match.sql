BEGIN;
DO $test$
DECLARE
  v_org text := gen_random_uuid()::text;
  v_actor text := gen_random_uuid()::text;
  v_auth uuid := gen_random_uuid();
  v_rows jsonb;
  v_preview jsonb;
  v_job jsonb;
  v_input jsonb := jsonb_build_object('firstName','Test','lastName','Synthetic','unitNumber','1001',
    'contractStartDate',(now() AT TIME ZONE 'Europe/Stockholm')::date,'rent',7000);
  v_one jsonb;
  v_stale jsonb;
  v_other text := gen_random_uuid()::text;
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
  INSERT INTO public."Property" (id,"organizationId",name,address,city)
    SELECT v_org||'-p'||i,v_org,'Hus '||i,'Testgatan','Teststad' FROM generate_series(1,3) i;
  INSERT INTO public."Organization" (id,name,"legalName") VALUES (v_other,'Other','Other');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES (v_other,'Other',v_other,'Other',true);
  INSERT INTO public."Property" (id,"organizationId",name,address,city)
    VALUES (v_other,v_other,'Other','Testgatan','Teststad');
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city)
    VALUES (v_other,v_other,v_other,'1001','APARTMENT','Testgatan','Teststad'),
           (v_org||'-u1',v_org,v_org||'-p1','1001','APARTMENT','Testgatan','Teststad');
  v_one := public.tenant_import_row_preview(v_org,v_input);
  IF v_one->>'unitId' IS DISTINCT FROM v_org||'-u1' THEN RAISE EXCEPTION 'wrong_single_match'; END IF;

  -- Two different houses at the same address may use the same local number.
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city)
    VALUES (v_org||'-u2',v_org,v_org||'-p2','1001','APARTMENT','Testgatan','Teststad');
  BEGIN
    INSERT INTO public."Unit" ("organizationId","propertyId","unitNumber",type,address,city)
      VALUES (v_org,v_org||'-p2','1001','APARTMENT','Testgatan','Teststad');
    RAISE EXCEPTION 'same_house_duplicate';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  v_stale := public.apply_tenant_import_row(v_org,v_actor,v_input||jsonb_build_object('decision',v_one->>'decision'));
  IF v_stale->>'status' IS DISTINCT FROM 'error' OR EXISTS (SELECT FROM public."Person" WHERE "organizationId"=v_org)
    THEN RAISE EXCEPTION 'stale_match_created_tenant'; END IF;
  IF public.tenant_import_row_preview(v_org,v_input||jsonb_build_object('propertyId',v_other))->>'status' IS DISTINCT FROM 'error'
    THEN RAISE EXCEPTION 'foreign_match'; END IF;
  IF (SELECT count(DISTINCT "propertyId") FROM public.contract_registration_unit_choices
      WHERE "organizationId"=v_org AND "unitNumber"='1001')<>2 THEN RAISE EXCEPTION 'picker_lost_property'; END IF;
  v_rows := jsonb_build_array(v_input, v_input||jsonb_build_object('propertyId',v_org||'-p2','email',v_org||'2@example.invalid'),
      v_input||jsonb_build_object('propertyId',v_org||'-p1','email',v_org||'1@example.invalid'));
  v_preview := public.preview_tenant_import_rows(v_org,v_actor,v_rows);
  IF v_preview->0->>'status' IS DISTINCT FROM 'error' OR position('propertyId' in v_preview->0->>'message')=0
    OR v_preview->1->>'status' IS DISTINCT FROM 'created' OR v_preview->2->>'status' IS DISTINCT FROM 'created'
    THEN RAISE EXCEPTION 'wrong_preview %',v_preview; END IF;
  v_job := public.tenant_import_job_command(v_org,v_actor,'prepare',NULL,
    jsonb_build_object('rows',v_rows,'decisions',jsonb_build_array('error',v_preview->1->>'decision',v_preview->2->>'decision')),0,repeat('b',64));
  v_job := public.tenant_import_job_command(v_org,v_actor,'batch',v_job->>'id',NULL,0);
  IF v_job->>'successRows' IS DISTINCT FROM '2' OR v_job->>'errorRows' IS DISTINCT FROM '1'
    OR (SELECT count(*) FROM public."Contract" c JOIN public."ContractParty" p ON p."contractId"=c.id
      JOIN public."Person" t ON t.id=p."personId" WHERE c."organizationId"=v_org AND
      ((c."unitId"=v_org||'-u1' AND t.email=v_org||'1@example.invalid') OR
       (c."unitId"=v_org||'-u2' AND t.email=v_org||'2@example.invalid')))<>2
    THEN RAISE EXCEPTION 'incorrect_property_assignment %',v_job->'rowResults'; END IF;
  IF public.tenant_import_job_command(v_org,v_actor,'batch',v_job->>'id',NULL,0)->'rowResults' IS DISTINCT FROM v_job->'rowResults'
    THEN RAISE EXCEPTION 'replay_changed_match'; END IF;

  -- Relocation of an otherwise unique unit also invalidates a reviewed decision.
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city)
    VALUES (v_org||'-moved',v_org,v_org||'-p1','1002','APARTMENT','Testgatan','Teststad');
  v_input := v_input||jsonb_build_object('unitNumber','1002');
  v_one := public.tenant_import_row_preview(v_org,v_input);
  UPDATE public."Unit" SET "propertyId"=v_org||'-p3' WHERE id=v_org||'-moved';
  v_stale := public.apply_tenant_import_row(v_org,v_actor,v_input||jsonb_build_object('decision',v_one->>'decision'));
  IF v_stale->>'status' IS DISTINCT FROM 'error' OR EXISTS (SELECT FROM public."Contract" WHERE "unitId"=v_org||'-moved')
    THEN RAISE EXCEPTION 'relocated_unit_requires_review'; END IF;
END;
$test$;
ROLLBACK;
