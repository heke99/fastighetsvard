-- K11/K125–127. Four synthetic contacts. Simulation tables only.
BEGIN;
DO $test$
DECLARE
  v_org text := gen_random_uuid()::text;
  v_actor text := gen_random_uuid()::text;
  v_auth uuid := gen_random_uuid();
  v_rows jsonb;
  v_batch jsonb; v_plan jsonb; v_request jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  INSERT INTO public."Organization" (id,name,"legalName") VALUES (v_org,'Synthetic import','Synthetic import');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES (v_org,'Synthetic import',v_org,'Synthetic import',true);
  INSERT INTO auth.users (id,email,raw_user_meta_data) VALUES (v_auth,v_auth::text || '@example.invalid','{"claim_mode":"invitation"}');
  INSERT INTO public."User" (id,"authUserId","organizationId",email,"emailVerifiedAt") VALUES (v_actor,v_auth,v_org,v_auth::text || '@example.invalid',now());
  INSERT INTO public."Role" (id,"organizationId",name,slug) VALUES (v_actor || '-role',v_org,'Synthetic','superadmin');
  INSERT INTO public."RolePermission" ("roleId",permission) VALUES (v_actor || '-role','*');
  INSERT INTO public."UserRole" ("userId","roleId") VALUES (v_actor,v_actor || '-role');
  UPDATE public."Role" SET "isSystem"=true WHERE id=v_actor||'-role';
  INSERT INTO public."Person"(id,"organizationId","firstName","lastName",email)
    SELECT v_org||'-p'||i,v_org,'Test','Contact',v_org||'-p'||i||'@example.invalid' FROM generate_series(1,3) i;
  INSERT INTO public."ImportJob"(id,"organizationId","importType",status,"createdByUserId","sourceHash","totalRows",
    "successRows","skippedRows","rowResults","startedAt","finishedAt")
    SELECT v_org,v_org,'contacts','COMPLETED',v_actor,repeat('a',64),3,3,0,
      jsonb_agg(jsonb_build_object('personId',v_org||'-p'||i)),now(),now() FROM generate_series(1,3) i;
  -- K126. The two pairs would give the same string if joined with a colon.
  INSERT INTO public."Property"(id,"organizationId",name,address,city) VALUES
    (v_org||':1',v_org,'QA A','QA','QA'),(v_org,v_org,'QA B','QA','QA');
  INSERT INTO public."Building"(id,"organizationId","propertyId",name) VALUES
    (v_org||'-b',v_org,v_org||':1','QA'),('1:'||v_org||'-b',v_org,v_org,'QA');
  INSERT INTO public."Unit"(id,"organizationId","propertyId","buildingId","unitNumber",type,address,city) VALUES
    (v_org||'-u1',v_org,v_org||':1',v_org||'-b','1','APARTMENT','QA','QA'),
    (v_org||'-u2',v_org,v_org,'1:'||v_org||'-b','2','APARTMENT','QA','QA');
  INSERT INTO public."Contract"(id,"organizationId","unitId","contractNumber","startDate",status,rent)
    SELECT v_org||'-c'||i,v_org,v_org||'-u'||i,v_org||'-n'||i,current_date-2,'ACTIVE',5500 FROM generate_series(1,2) i;
  INSERT INTO public."ContractParty"("contractId","personId",role)
    SELECT v_org||'-c'||i,v_org||'-p'||i,'TENANT' FROM generate_series(1,2) i;
  SET LOCAL ROLE service_role;
  v_rows:=public.read_mail_trial_audience(v_org,v_actor,NULL);
  IF jsonb_array_length(v_rows) IS DISTINCT FROM 3
    OR v_rows#>>'{0,homes,0,property}' IS DISTINCT FROM v_org||':1'
    OR v_rows#>>'{0,homes,0,building}' IS DISTINCT FROM v_org||'-b'
    OR v_rows#>>'{1,homes,0,property}' IS DISTINCT FROM v_org
    OR v_rows#>>'{1,homes,0,building}' IS DISTINCT FROM '1:'||v_org||'-b'
    THEN RAISE EXCEPTION 'K126 wrong property-building pairs'; END IF;
  -- K125. Choose first and third contacts only. One address changes after review.
  v_plan:=jsonb_build_object('snapshot',repeat('1',64),'copies',jsonb_build_array(
    jsonb_build_object('person',v_rows->0,'channel','email'),jsonb_build_object('person',v_rows->2,'channel','email')));
  RESET ROLE;
  UPDATE public."Person" SET email=v_org||'-new@example.invalid' WHERE id=v_org||'-p3' AND "organizationId"=v_org;
  SET LOCAL ROLE service_role;
  BEGIN
    PERFORM public.mail_trial_command(v_org,v_actor,NULL,'enqueue',v_plan);
    RAISE EXCEPTION 'K125 stale review accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN IF SQLERRM <> 'trial_review_changed' THEN RAISE; END IF; END;
  IF EXISTS(SELECT FROM public."MailTrialBatch" WHERE "organizationId"=v_org) THEN RAISE EXCEPTION 'K125 partial batch'; END IF;
  v_rows:=public.read_mail_trial_audience(v_org,v_actor,NULL);
  IF v_rows#>>'{2,email}' IS DISTINCT FROM v_org||'-new@example.invalid' THEN RAISE EXCEPTION 'K125 stale address'; END IF;
  v_plan:=jsonb_build_object('snapshot',repeat('2',64),'copies',jsonb_build_array(
    jsonb_build_object('person',v_rows->0,'channel','email'),jsonb_build_object('person',v_rows->2,'channel','email')));
  v_batch:=public.mail_trial_command(v_org,v_actor,NULL,'enqueue',v_plan);
  IF v_batch->>'pending' IS DISTINCT FROM '2'
    OR public.mail_trial_command(v_org,v_actor,NULL,'enqueue',v_plan)->>'id' IS DISTINCT FROM v_batch->>'id'
    THEN RAISE EXCEPTION 'K11 selected batch or retry incorrect'; END IF;
  v_request:=jsonb_build_object('id',v_batch->>'id');
  RESET ROLE;
  INSERT INTO public."Person"(id,"organizationId","firstName","lastName",email)
    VALUES(v_org||'-p4',v_org,'Test','Contact',v_org||'-p4@example.invalid');
  INSERT INTO public."ImportJob"(id,"organizationId","importType",status,"createdByUserId","sourceHash","totalRows",
    "successRows","skippedRows","rowResults","startedAt","finishedAt")
    VALUES(v_org||'-more',v_org,'contacts','COMPLETED',v_actor,repeat('b',64),1,1,0,
      jsonb_build_array(jsonb_build_object('personId',v_org||'-p4')),now(),now());
  SET LOCAL ROLE service_role;
  IF jsonb_array_length(public.read_mail_trial_audience(v_org,v_actor,NULL)) IS DISTINCT FROM 4 THEN RAISE EXCEPTION 'K127 audience did not expand'; END IF;
  PERFORM public.mail_trial_command(v_org,v_actor,NULL,'pause',v_request);
  v_batch:=public.mail_trial_command(v_org,v_actor,NULL,'status',v_request);
  IF v_batch->>'paused' IS DISTINCT FROM 'true' OR v_batch->>'pending' IS DISTINCT FROM '2'
    OR public.mail_trial_command(v_org,v_actor,NULL,'claim',v_request)->>'claimed' IS DISTINCT FROM '0'
    THEN RAISE EXCEPTION 'K127 pause/status failed'; END IF;
  PERFORM public.mail_trial_command(v_org,v_actor,NULL,'resume',v_request);
  IF public.mail_trial_command(v_org,v_actor,NULL,'claim',v_request)->>'claimed' IS DISTINCT FROM '2'
    OR (SELECT array_agg("personId" ORDER BY "personId") FROM public."MailTrialDelivery" WHERE "batchId"=(v_batch->>'id')::uuid)
      IS DISTINCT FROM ARRAY[v_org||'-p1',v_org||'-p3']
    THEN RAISE EXCEPTION 'K11/K127 selection changed'; END IF;
  RESET ROLE;
  IF EXISTS(SELECT FROM public."OutboxEvent" WHERE "organizationId"=v_org)
    OR EXISTS(SELECT FROM public."Message" WHERE "organizationId"=v_org) THEN RAISE EXCEPTION 'non-trial side effects'; END IF;
END;
$test$;
ROLLBACK;
