BEGIN;
DO $test$
DECLARE
  v_org text := gen_random_uuid()::text;
  v_actor text := gen_random_uuid()::text;
  v_auth uuid := gen_random_uuid();
  v_rows jsonb;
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

  EXECUTE 'SET LOCAL ROLE service_role';
  BEGIN
    PERFORM public.read_mail_trial_audience(v_org,v_actor,NULL);
    RAISE EXCEPTION 'unauthorized_preview';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'RESET ROLE';
  UPDATE public."Role" SET slug='superadmin',"isSystem"=true WHERE id=v_actor||'-role';
  INSERT INTO public."RolePermission" ("roleId",permission) VALUES (v_actor || '-role','*');
  INSERT INTO public."Person"(id,"organizationId","firstName","lastName",email,"protectedIdentity") VALUES
    (v_org||'-a',v_org,'Test','Contact','one@example.invalid',false),
    (v_org||'-b',v_org,'Test','Contact','two@example.invalid',true),
    (v_org||'-c',v_org,'Test','Contact','three@example.org',false);
  INSERT INTO public."ImportJob"(id,"organizationId","importType",status,"createdByUserId","sourceHash","totalRows",
    "successRows","skippedRows","rowResults","startedAt","finishedAt")
    VALUES (v_org,v_org,'contacts','COMPLETED',v_actor,repeat('a',64),3,3,0,
      jsonb_build_array(jsonb_build_object('personId',v_org||'-a'),jsonb_build_object('personId',v_org||'-b'),
        jsonb_build_object('personId',v_org||'-c')),now(),now());
  EXECUTE 'SET LOCAL ROLE service_role';
  v_rows:=public.read_mail_trial_audience(v_org,v_actor,NULL);
  IF jsonb_array_length(v_rows) IS DISTINCT FROM 1 OR v_rows->0->>'id' IS DISTINCT FROM v_org||'-a'
    OR v_rows->0->>'portal' IS DISTINCT FROM 'false' OR v_rows->0->'imports'->>0 IS DISTINCT FROM v_org
    THEN RAISE EXCEPTION 'wrong_trial_audience'; END IF;
  IF public.read_mail_trial_audience(v_org,v_actor,v_org||'-b') IS DISTINCT FROM '[]'::jsonb
    OR EXISTS(SELECT FROM public."OutboxEvent" WHERE "organizationId"=v_org)
    OR EXISTS(SELECT FROM public."Message" WHERE "organizationId"=v_org) THEN RAISE EXCEPTION 'unsafe_trial'; END IF;
END;
$test$;
ROLLBACK;
