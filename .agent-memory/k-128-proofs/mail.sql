-- K07 K12 K33 K15. Isolated trial only. No transport or real outbox.
BEGIN;
DO $test$
DECLARE
  v_org text := gen_random_uuid()::text;
  v_actor text := gen_random_uuid()::text;
  v_auth uuid := gen_random_uuid();
  v_rows jsonb;
  v_batch jsonb; v_plan jsonb; v_request jsonb; v_claim jsonb; v_direct jsonb; v_portal uuid:=gen_random_uuid();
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
    SELECT v_org||'-p'||i,v_org,'Test','Contact',v_org||'-p'||i||'@example.invalid' FROM generate_series(1,20) i;
  INSERT INTO public."ImportJob"(id,"organizationId","importType",status,"createdByUserId","sourceHash","totalRows",
    "successRows","skippedRows","rowResults","startedAt","finishedAt")
    SELECT v_org,v_org,'contacts','COMPLETED',v_actor,repeat('a',64),20,20,0,
      jsonb_agg(jsonb_build_object('personId',v_org||'-p'||i)),now(),now() FROM generate_series(1,20) i;
  INSERT INTO auth.users(id,email,raw_user_meta_data)
    VALUES(v_portal,v_org||'-p1@example.invalid','{"claim_mode":"invitation"}');
  INSERT INTO public."User"(id,"authUserId","organizationId","personId",email,"emailVerifiedAt")
    VALUES(v_portal::text,v_portal,v_org,v_org||'-p1',v_org||'-p1@example.invalid',now());
  SET LOCAL ROLE service_role;
  v_rows:=public.read_mail_trial_audience(v_org,v_actor,NULL);
  v_direct:=public.read_mail_trial_audience(v_org,v_actor,v_org||'-p2');
  IF jsonb_array_length(v_rows) IS DISTINCT FROM 20 OR jsonb_array_length(v_direct) IS DISTINCT FROM 1
    OR v_direct#>>'{0,id}' IS DISTINCT FROM v_org||'-p2' OR v_direct#>>'{0,email}' IS DISTINCT FROM v_org||'-p2@example.invalid'
    OR v_rows#>>'{0,id}' IS DISTINCT FROM v_org||'-p1' OR v_rows#>>'{0,portal}' IS DISTINCT FROM 'true'
    OR v_rows#>>'{0,name}' IS DISTINCT FROM v_direct#>>'{0,name}' THEN RAISE EXCEPTION 'K12 wrong namesake'; END IF;
  -- Mimic the already reviewed group plan. The database receives a digest, not a subject or body.
  SELECT jsonb_build_object('snapshot',encode(sha256(convert_to('QA group '||v_org,'UTF8')),'hex'),
    'copies',jsonb_agg(jsonb_build_object('person',p,'channel','email'))||
      jsonb_build_array(jsonb_build_object('person',v_rows->0,'channel','portal')))
    INTO v_plan FROM jsonb_array_elements(v_rows) p;
  BEGIN
    PERFORM public.mail_trial_command(v_org,v_actor,v_org||'-p2','enqueue',v_plan);
    RAISE EXCEPTION 'K12 direct request included namesakes';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN IF SQLERRM <> 'trial_review_changed' THEN RAISE; END IF; END;
  v_batch:=public.mail_trial_command(v_org,v_actor,NULL,'enqueue',v_plan);
  IF v_batch->>'pending' IS DISTINCT FROM '21'
    OR public.mail_trial_command(v_org,v_actor,NULL,'enqueue',v_plan)->>'id' IS DISTINCT FROM v_batch->>'id'
    THEN RAISE EXCEPTION 'K07 group replay'; END IF;
  v_request:=jsonb_build_object('id',v_batch->>'id');
  v_claim:=public.mail_trial_command(v_org,v_actor,NULL,'claim',v_request);
  IF v_claim->>'claimed' IS DISTINCT FROM '20' OR v_claim->>'pending' IS DISTINCT FROM '1'
    THEN RAISE EXCEPTION 'K15 first window'; END IF;
  PERFORM public.mail_trial_command(v_org,v_actor,NULL,'receipt',
    v_request||jsonb_build_object('lease',v_claim->>'lease','result','delivered'));
  RESET ROLE;
  -- Move only our synthetic claims into a previous window, without waiting or generating load.
  UPDATE public."MailTrialDelivery" SET "claimedAt"=clock_timestamp()-interval '2 seconds'
    WHERE "batchId"=(v_batch->>'id')::uuid AND status='delivered';
  SET LOCAL ROLE service_role;
  v_claim:=public.mail_trial_command(v_org,v_actor,NULL,'claim',v_request);
  IF v_claim->>'claimed' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'K15 second window'; END IF;
  v_batch:=public.mail_trial_command(v_org,v_actor,NULL,'receipt',
    v_request||jsonb_build_object('lease',v_claim->>'lease','result','delivered'));
  IF v_batch->>'delivered' IS DISTINCT FROM '21'
    OR (SELECT count(DISTINCT "personId") FROM public."MailTrialDelivery" WHERE "batchId"=(v_batch->>'id')::uuid AND channel='email')<>20
    OR NOT EXISTS (SELECT FROM public."MailTrialDelivery" WHERE "batchId"=(v_batch->>'id')::uuid AND channel='portal' AND "personId"=v_org||'-p1')
    OR (SELECT count(DISTINCT (history->-1->>'providerId')) FROM public."MailTrialDelivery" WHERE "batchId"=(v_batch->>'id')::uuid AND status='delivered')<>21
    THEN RAISE EXCEPTION 'K07/K33 missing individual trial receipts'; END IF;
  v_plan:=jsonb_build_object('snapshot',encode(sha256(convert_to('QA direct '||v_org,'UTF8')),'hex'),
    'copies',jsonb_build_array(jsonb_build_object('person',v_direct->0,'channel','email')));
  v_batch:=public.mail_trial_command(v_org,v_actor,v_org||'-p2','enqueue',v_plan);
  v_request:=jsonb_build_object('id',v_batch->>'id');
  v_claim:=public.mail_trial_command(v_org,v_actor,v_org||'-p2','claim',v_request);
  v_batch:=public.mail_trial_command(v_org,v_actor,v_org||'-p2','receipt',
    v_request||jsonb_build_object('lease',v_claim->>'lease','result','delivered'));
  IF v_batch->>'delivered' IS DISTINCT FROM '1' OR NOT EXISTS (SELECT FROM public."MailTrialDelivery"
    WHERE "batchId"=(v_batch->>'id')::uuid AND channel='email' AND "personId"=v_org||'-p2' AND status='delivered')
    THEN RAISE EXCEPTION 'K12 direct receipt'; END IF;
  RESET ROLE;
  IF EXISTS(SELECT FROM public."OutboxEvent" WHERE "organizationId"=v_org)
    OR EXISTS(SELECT FROM public."Message" WHERE "organizationId"=v_org)
    THEN RAISE EXCEPTION 'non-trial effects'; END IF;
END;
$test$;
ROLLBACK;
