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
  INSERT INTO public."UserRole" ("userId","roleId") VALUES (v_actor,v_actor || '-role');
  INSERT INTO public."RolePermission" ("roleId",permission) VALUES (v_actor || '-role','imports:contacts');
  v_rows := '[{"firstName":"Åsa","lastName":"Öberg","email":"qa1@example.invalid","externalSystem":"Källa","externalCustomerId":"001","phone":"+46700000001"},{"firstName":"Åsa","lastName":"Öberg","email":"qa2@example.invalid","externalSystem":"Källa","externalCustomerId":"002","phone":"+46700000002"}]'::jsonb;
  -- K28. Preview the boundary only. No mass write.
  SELECT jsonb_agg((v_rows->0)||jsonb_build_object('email',v_org||'-'||i||'@example.invalid','externalCustomerId',i::text))
    INTO v_contacts FROM generate_series(1,2000)i;
  IF public.import_contacts_only(v_org,v_actor,v_contacts,NULL)->>'new' IS DISTINCT FROM '2000'
    THEN RAISE EXCEPTION 'wrong preview limit'; END IF;
  FOREACH v_decisions IN ARRAY ARRAY['[]'::jsonb,v_contacts||jsonb_build_array(v_rows->0)] LOOP
    BEGIN
      PERFORM public.import_contacts_only(v_org,v_actor,v_decisions,NULL);
      RAISE EXCEPTION 'invalid size accepted';
    EXCEPTION WHEN SQLSTATE '22023' THEN IF SQLERRM<>'invalid_import_source' THEN RAISE; END IF; END;
  END LOOP;
  IF EXISTS(SELECT FROM public."Person" WHERE "organizationId"=v_org)
    OR EXISTS(SELECT FROM public."ImportJob" WHERE "organizationId"=v_org) THEN RAISE EXCEPTION 'preview wrote rows'; END IF;
  -- K24, K26, K61. Inputs from parse.cjs, including Swedish headers and +46 phones.
  v_preview:=public.import_contacts_only(v_org,v_actor,v_rows,NULL);
  v_job:=public.import_contacts_only(v_org,v_actor,v_rows,v_preview->>'decision');
  IF v_job->>'created' IS DISTINCT FROM '2' OR
    (SELECT count(*) FROM public."Person" p JOIN public."ExternalReference" er ON er."personId"=p.id
       AND er."organizationId"=p."organizationId" JOIN jsonb_array_elements(v_rows) x ON x->>'email'=p.email
       WHERE p."organizationId"=v_org AND p."firstName"='Åsa' AND p."lastName"='Öberg'
       AND er."externalId"=x->>'externalCustomerId' AND er."externalSystem"='Källa' AND p.phone=x->>'phone')<>2
    THEN RAISE EXCEPTION 'lost fields'; END IF;
  -- A different external ID sharing one of the emails must not create another reference.
  v_contacts:=jsonb_set(v_rows,'{0,externalCustomerId}','"003"');
  IF public.import_contacts_only(v_org,v_actor,v_contacts,NULL)->'conflicts' IS DISTINCT FROM '[1]'::jsonb
    OR (SELECT count(*) FROM public."ExternalReference" WHERE "organizationId"=v_org)<>2
    OR EXISTS(SELECT FROM public."Invitation" WHERE "organizationId"=v_org)
    OR EXISTS(SELECT FROM public."OutboxEvent" WHERE "organizationId"=v_org)
    OR EXISTS(SELECT FROM public."Contract" WHERE "organizationId"=v_org)
    THEN RAISE EXCEPTION 'unexpected side effect'; END IF;
END;
$test$;
ROLLBACK;
