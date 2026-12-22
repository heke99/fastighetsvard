BEGIN;
DO $test$
DECLARE
  v_org text := gen_random_uuid()::text;
  v_actor text := gen_random_uuid()::text;
  v_auth uuid := gen_random_uuid();
  v_rows jsonb;
  v_batch jsonb; v_claim jsonb; v_plan jsonb; v_request jsonb; outcome text;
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

  IF has_table_privilege('authenticated','public."MailTrialDelivery"','SELECT')
    OR has_function_privilege('authenticated','public.mail_trial_command(text,text,text,text,jsonb)','execute')
    THEN RAISE EXCEPTION 'trial_scope_leak'; END IF;
  v_plan:=jsonb_build_object('snapshot',repeat('1',64),'copies',jsonb_build_array(
    jsonb_build_object('person',v_rows->0,'channel','email')));
  v_batch:=public.mail_trial_command(v_org,v_actor,NULL,'enqueue',v_plan);
  IF v_batch->>'pending' IS DISTINCT FROM '1'
    OR public.mail_trial_command(v_org,v_actor,NULL,'enqueue',v_plan)->>'id' IS DISTINCT FROM v_batch->>'id'
    THEN RAISE EXCEPTION 'trial_duplicate_batch'; END IF;
  v_request:=jsonb_build_object('id',v_batch->>'id');
  PERFORM public.mail_trial_command(v_org,v_actor,NULL,'pause',v_request);
  IF public.mail_trial_command(v_org,v_actor,NULL,'claim',v_request)->>'claimed' IS DISTINCT FROM '0'
    THEN RAISE EXCEPTION 'trial_pause_failed'; END IF;
  PERFORM public.mail_trial_command(v_org,v_actor,NULL,'resume',v_request);
  v_claim:=public.mail_trial_command(v_org,v_actor,NULL,'claim',v_request);
  IF v_claim->>'claimed' IS DISTINCT FROM '1'
    OR public.mail_trial_command(v_org,v_actor,NULL,'claim',v_request)->>'claimed' IS DISTINCT FROM '0'
    THEN RAISE EXCEPTION 'trial_double_claim'; END IF;
  v_request:=v_request||jsonb_build_object('lease',v_claim->>'lease');
  PERFORM public.mail_trial_command(v_org,v_actor,NULL,'receipt',v_request||'{"result":"temporary"}');
  IF public.mail_trial_command(v_org,v_actor,NULL,'claim',v_request)->>'claimed' IS DISTINCT FROM '0'
    THEN RAISE EXCEPTION 'trial_retry_throttling'; END IF;
  EXECUTE 'RESET ROLE';
  UPDATE public."MailTrialDelivery" SET "notBefore"=now()-interval '10 seconds' WHERE "batchId"=(v_batch->>'id')::uuid;
  EXECUTE 'SET LOCAL ROLE service_role';
  v_claim:=public.mail_trial_command(v_org,v_actor,NULL,'claim',v_request);
  IF v_claim->>'claimed' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'trial_retry_missing'; END IF;
  IF public.mail_trial_command(v_org,v_actor,NULL,'receipt',v_request||'{"result":"delivered"}')->>'delivered' IS DISTINCT FROM '0'
    THEN RAISE EXCEPTION 'trial_replaced_lease'; END IF;
  v_request:=v_request||jsonb_build_object('lease',v_claim->>'lease');
  PERFORM public.mail_trial_command(v_org,v_actor,NULL,'receipt',v_request||'{"result":"delivered"}');
  IF public.mail_trial_command(v_org,v_actor,NULL,'receipt',v_request||'{"result":"delivered"}')->>'delivered' IS DISTINCT FROM '1'
    OR (SELECT jsonb_array_length(history) FROM public."MailTrialDelivery" WHERE "batchId"=(v_batch->>'id')::uuid)<>4
    THEN RAISE EXCEPTION 'trial_duplicate_receipt'; END IF;
  IF (SELECT count(DISTINCT event->>'providerId') FROM public."MailTrialDelivery" d
        CROSS JOIN LATERAL jsonb_array_elements(d.history) event
        WHERE "batchId"=(v_batch->>'id')::uuid AND event ? 'providerId') IS DISTINCT FROM 1
    THEN RAISE EXCEPTION 'trial_provider_identity_changed'; END IF;
  -- Opt-out or protection may change after the claim and before the
  -- synthetic transport executes. A stale claim must never emit a receipt.
  FOREACH outcome IN ARRAY ARRAY['opted_out','not_eligible','address_shared'] LOOP
    v_batch:=public.mail_trial_command(v_org,v_actor,NULL,'enqueue',
      v_plan||jsonb_build_object('snapshot',encode(extensions.digest(outcome,'sha256'),'hex')));
    v_request:=jsonb_build_object('id',v_batch->>'id');
    v_claim:=public.mail_trial_command(v_org,v_actor,NULL,'claim',v_request);
    IF v_claim->>'claimed' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'missing_trial_lease'; END IF;
    EXECUTE 'RESET ROLE';
    UPDATE public."Person" SET "optionalNotificationsEnabled"=(outcome<>'opted_out'),
      "protectedIdentity"=(outcome='not_eligible') WHERE id=v_org||'-a';
    IF outcome='address_shared' THEN
      UPDATE public."Person" SET email='One@example.invalid' WHERE id=v_org||'-b';
    END IF;
    EXECUTE 'SET LOCAL ROLE service_role';
    v_request:=v_request||jsonb_build_object('lease',v_claim->>'lease','result','delivered');
    PERFORM public.mail_trial_command(v_org,v_actor,NULL,'receipt',v_request);
    IF public.mail_trial_command(v_org,v_actor,NULL,'receipt',v_request)->>'skipped' IS DISTINCT FROM '1'
      OR NOT EXISTS (SELECT FROM public."MailTrialDelivery" WHERE "batchId"=(v_batch->>'id')::uuid
        AND status='skipped' AND history->-1->>'event'=outcome AND NOT (history->-1 ? 'providerId'))
      THEN RAISE EXCEPTION 'stale_trial_delivery_after_claim: %',outcome; END IF;
    EXECUTE 'RESET ROLE';
    UPDATE public."Person" SET "optionalNotificationsEnabled"=true, "protectedIdentity"=false WHERE id=v_org||'-a';
    UPDATE public."Person" SET email='two@example.invalid' WHERE id=v_org||'-b';
    EXECUTE 'SET LOCAL ROLE service_role';
  END LOOP;
  FOREACH outcome IN ARRAY ARRAY['unknown','permanent','bounced','changed','expired'] LOOP
    v_batch:=public.mail_trial_command(v_org,v_actor,NULL,'enqueue',
      v_plan||jsonb_build_object('snapshot',encode(extensions.digest(outcome,'sha256'),'hex')));
    v_request:=jsonb_build_object('id',v_batch->>'id');
    IF outcome='changed' THEN
      EXECUTE 'RESET ROLE';
      UPDATE public."Person" SET "optionalNotificationsEnabled"=false WHERE id=v_org||'-a';
      EXECUTE 'SET LOCAL ROLE service_role';
    END IF;
    v_claim:=public.mail_trial_command(v_org,v_actor,NULL,'claim',v_request);
    IF outcome='expired' THEN
      EXECUTE 'RESET ROLE';
      UPDATE public."MailTrialDelivery" SET "leaseUntil"=now()-interval '10 seconds' WHERE "batchId"=(v_batch->>'id')::uuid;
      EXECUTE 'SET LOCAL ROLE service_role';
    ELSIF outcome='changed' THEN
      EXECUTE 'RESET ROLE';
      UPDATE public."Person" SET "optionalNotificationsEnabled"=true WHERE id=v_org||'-a';
      EXECUTE 'SET LOCAL ROLE service_role';
    ELSE
      PERFORM public.mail_trial_command(v_org,v_actor,NULL,'receipt',
        v_request||jsonb_build_object('lease',v_claim->>'lease','result',outcome));
    END IF;
    v_claim:=public.mail_trial_command(v_org,v_actor,NULL,'claim',v_request);
    IF v_claim->>'claimed' IS DISTINCT FROM '0'
      OR v_claim->>(CASE outcome WHEN 'expired' THEN 'unknown' WHEN 'changed' THEN 'skipped' ELSE outcome END) IS DISTINCT FROM '1'
      THEN RAISE EXCEPTION 'trial_terminal_status: %',outcome; END IF;
  END LOOP;
  IF EXISTS(SELECT FROM public."OutboxEvent" WHERE "organizationId"=v_org)
    OR EXISTS(SELECT FROM public."Message" WHERE "organizationId"=v_org) THEN RAISE EXCEPTION 'trial_wrote_live_rows'; END IF;
  -- A later import may not expand the previously reviewed one-person batch.
  v_batch:=public.mail_trial_command(v_org,v_actor,NULL,'enqueue',
    v_plan||jsonb_build_object('snapshot',repeat('2',64)));
  EXECUTE 'RESET ROLE';
  INSERT INTO public."Person"(id,"organizationId","firstName","lastName",email)
    SELECT v_org||'-bulk-'||n,v_org,'Test','Contact','bulk-'||n||'@example.invalid' FROM generate_series(1,1999) n;
  INSERT INTO public."ImportJob"(id,"organizationId","importType",status,"createdByUserId","sourceHash","totalRows",
    "successRows","skippedRows","rowResults","startedAt","finishedAt")
    SELECT v_org||'-bulk',v_org,'contacts','COMPLETED',v_actor,repeat('b',64),1999,1999,0,
      jsonb_agg(jsonb_build_object('personId',v_org||'-bulk-'||n)),now(),now() FROM generate_series(1,1999) n;
  EXECUTE 'SET LOCAL ROLE service_role';
  v_request:=jsonb_build_object('id',v_batch->>'id');
  v_claim:=public.mail_trial_command(v_org,v_actor,NULL,'claim',v_request);
  IF v_claim->>'claimed' IS DISTINCT FROM '1'
    OR public.mail_trial_command(v_org,v_actor,NULL,'receipt',
      v_request||jsonb_build_object('lease',v_claim->>'lease','result','delivered'))->>'delivered' IS DISTINCT FROM '1'
    OR EXISTS (SELECT FROM public."MailTrialDelivery" WHERE "batchId"=(v_batch->>'id')::uuid AND "personId"<>v_org||'-a')
    THEN RAISE EXCEPTION 'trial_expanded_after_import'; END IF;
  EXECUTE 'RESET ROLE';
  -- Move the test's previous lease stamps outside the independent 1s budget.
  UPDATE public."MailTrialDelivery" SET "claimedAt"=now()-interval '10 seconds'
    WHERE "batchId" IN (SELECT id FROM public."MailTrialBatch" WHERE "organizationId"=v_org);
  EXECUTE 'SET LOCAL ROLE service_role';
  v_rows:=public.read_mail_trial_audience(v_org,v_actor,NULL);
  IF jsonb_array_length(v_rows) IS DISTINCT FROM 2000 THEN RAISE EXCEPTION 'trial_scope_lost'; END IF;
  SELECT jsonb_build_object('snapshot',repeat('3',64),'copies',
    jsonb_agg(jsonb_build_object('person',r,'channel','email'))) INTO v_plan FROM jsonb_array_elements(v_rows) r;
  v_batch:=public.mail_trial_command(v_org,v_actor,NULL,'enqueue',v_plan);
  IF v_batch->>'pending' IS DISTINCT FROM '2000' THEN RAISE EXCEPTION 'trial_bulk_size'; END IF;
  v_request:=jsonb_build_object('id',v_batch->>'id');
  v_claim:=public.mail_trial_command(v_org,v_actor,NULL,'claim',v_request);
  IF v_claim->>'claimed' IS DISTINCT FROM '20' OR v_claim->>'pending' IS DISTINCT FROM '1980'
    THEN RAISE EXCEPTION 'trial_rate_cap'; END IF;
  v_claim:=public.mail_trial_command(v_org,v_actor,NULL,'receipt',
    v_request||jsonb_build_object('lease',v_claim->>'lease','result','delivered'));
  IF v_claim->>'delivered' IS DISTINCT FROM '20' OR v_claim->>'processing' IS DISTINCT FROM '0'
    OR EXISTS(SELECT FROM public."OutboxEvent" WHERE "organizationId"=v_org)
    THEN RAISE EXCEPTION 'trial_bulk_receipt'; END IF;
  -- Advance the synthetic claim history one window per iteration. This
  -- proves cardinality and deduplication, not real provider throughput.
  FOR step IN 1..99 LOOP
    EXECUTE 'RESET ROLE';
    UPDATE public."MailTrialDelivery" SET "claimedAt"=now()-interval '10 seconds'
      WHERE "batchId"=(v_batch->>'id')::uuid AND "claimedAt">clock_timestamp()-interval '1 second';
    EXECUTE 'SET LOCAL ROLE service_role';
    v_claim:=public.mail_trial_command(v_org,v_actor,NULL,'claim',v_request);
    IF v_claim->>'claimed' IS DISTINCT FROM '20' THEN RAISE EXCEPTION 'trial_claim_missing'; END IF;
    v_claim:=public.mail_trial_command(v_org,v_actor,NULL,'receipt',
      v_request||jsonb_build_object('lease',v_claim->>'lease','result','delivered'));
  END LOOP;
  IF v_claim->>'delivered' IS DISTINCT FROM '2000' OR v_claim->>'pending' IS DISTINCT FROM '0'
    OR EXISTS(SELECT FROM public."OutboxEvent" WHERE "organizationId"=v_org)
    THEN RAISE EXCEPTION 'trial_bulk_incomplete'; END IF;
  EXECUTE 'RESET ROLE';
  INSERT INTO public."Person"(id,"organizationId","firstName","lastName",email)
    VALUES(v_org||'-overflow',v_org,'Test','Contact','overflow@example.invalid');
  INSERT INTO public."ImportJob"(id,"organizationId","importType",status,"createdByUserId","sourceHash","totalRows",
    "successRows","skippedRows","rowResults","startedAt","finishedAt")
    VALUES(v_org||'-overflow',v_org,'contacts','COMPLETED',v_actor,repeat('c',64),1,1,0,
      jsonb_build_array(jsonb_build_object('personId',v_org||'-overflow')),now(),now());
  EXECUTE 'SET LOCAL ROLE service_role';
  BEGIN
    PERFORM public.read_mail_trial_audience(v_org,v_actor,NULL);
    RAISE EXCEPTION 'missing_trial_limit';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM<>'trial_limit' THEN RAISE; END IF;
  END;
  IF public.mail_trial_command(v_org,v_actor,NULL,'pause',v_request)->>'paused' IS DISTINCT FROM 'true'
    OR public.mail_trial_command(v_org,v_actor,NULL,'status',v_request)->>'delivered' IS DISTINCT FROM '2000'
    THEN RAISE EXCEPTION 'trial_unavailable_after_audience_growth'; END IF;
  EXECUTE 'RESET ROLE';
  DELETE FROM public."RolePermission" WHERE "roleId"=v_actor||'-role' AND permission='*';
  EXECUTE 'SET LOCAL ROLE service_role';
  BEGIN
    PERFORM public.mail_trial_command(v_org,v_actor,NULL,'status',v_request);
    RAISE EXCEPTION 'trial_access_after_role_removal';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'drained % deliveries over 100 simulated ticks',v_claim->>'delivered';
END;
$test$;
ROLLBACK;
