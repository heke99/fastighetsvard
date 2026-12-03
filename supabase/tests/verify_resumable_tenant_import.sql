-- FAD-154: 500 rows, interruption inside a batch, durable replay and retention.
-- All fixtures, fault injection and assertions are rolled back.
BEGIN;

CREATE FUNCTION pg_temp.fad154_interrupt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."contractNumber" = current_setting('fad154.interrupt_contract', true) THEN
    RAISE EXCEPTION 'synthetic_import_interruption' USING ERRCODE = '58000';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER fad154_interrupt BEFORE INSERT ON public."Contract" FOR EACH ROW EXECUTE FUNCTION pg_temp.fad154_interrupt();

DO $test$
DECLARE
  v_org text := gen_random_uuid()::text;
  v_actor text := gen_random_uuid()::text;
  v_auth uuid := gen_random_uuid();
  v_rows jsonb;
  v_preview jsonb;
  v_job jsonb;
  v_first jsonb;
  v_job_id text;
  v_source_hash text;
  v_recovery_hash text := repeat('a',64);
  v_attempt uuid := gen_random_uuid();
  v_skip_attempt uuid := gen_random_uuid();
  v_preserved_receipt jsonb;
  v_second_id text;
  v_offset integer;
  v_started timestamptz;
  v_preview_ms numeric;
  v_import_ms numeric;
  v_count integer;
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
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city)
    SELECT v_org || '-unit-' || i,v_org,v_org || '-property','FAD154-' || i,'APARTMENT','Testgatan','Teststad'
      FROM generate_series(1,500) i WHERE i <> 400;
  INSERT INTO public."Person" (id,"organizationId","firstName","lastName",email,"personalNumber") VALUES
    (v_org || '-person-a',v_org,'Synthetic','A',v_org || '-a@example.invalid','196001010001'),
    (v_org || '-person-b',v_org,'Synthetic','B',v_org || '-b@example.invalid','196001010002');
  SELECT jsonb_agg(jsonb_build_object(
    'firstName','Synthetic','lastName','Tenant','unitNumber','FAD154-' || i,
    'contractNumber','FAD154-' || v_org || '-' || i,'contractStartDate',CURRENT_DATE::text,'rent',CASE WHEN i=299 THEN NULL ELSE 8500 END,
    'email',CASE WHEN i=450 THEN v_org || '-a@example.invalid' ELSE v_org || '-' || i || '@example.invalid' END,
    'personalNumber',CASE WHEN i=450 THEN '196001010002' ELSE '' END,
    'inputError',CASE WHEN i=299 THEN 'Ogiltig hyra.' ELSE NULL END
  ) ORDER BY i) INTO v_rows FROM generate_series(1,500) i;

  v_started := clock_timestamp();
  v_preview := public.preview_tenant_import_rows(v_org,v_actor,v_rows);
  v_preview_ms := extract(epoch FROM clock_timestamp()-v_started)*1000;
  IF jsonb_array_length(v_preview) <> 500
    OR (SELECT count(*) FROM jsonb_array_elements(v_preview) r WHERE r->>'status'='error') <> 3
    OR EXISTS (SELECT 1 FROM public."Contract" WHERE "organizationId"=v_org)
    OR EXISTS (SELECT 1 FROM public."ImportJob" WHERE "organizationId"=v_org) THEN
    RAISE EXCEPTION 'preview_must_be_complete_and_write_no_business_or_job_rows';
  END IF;

  v_job := public.tenant_import_job_command(v_org,v_actor,'prepare',NULL,v_rows,0);
  v_job_id := v_job->>'id';
  v_source_hash := v_job->>'sourceHash';
  IF v_job ? 'sourceRows' OR (v_job->>'processedRows')::integer <> 0 THEN RAISE EXCEPTION 'prepare_leaked_source_or_processed_rows'; END IF;
  IF (SELECT jsonb_array_length("sourceRows") FROM public."ImportJob" WHERE id=v_job_id) <> 500 THEN RAISE EXCEPTION 'durable_source_missing'; END IF;
  IF EXISTS (SELECT 1 FROM public."ImportJob" j, jsonb_array_elements(j."sourceRows") r
    WHERE j.id=v_job_id AND (r->>'id' IS NULL OR r->>'hash' !~ '^[0-9a-f]{64}$')) THEN RAISE EXCEPTION 'durable_row_identity_missing'; END IF;
  IF public.tenant_import_job_command(v_org,v_actor,'prepare',NULL,v_rows,0)->>'id' IS DISTINCT FROM v_job_id THEN RAISE EXCEPTION 'same_source_created_second_job'; END IF;

  v_started := clock_timestamp();
  v_first := public.tenant_import_job_command(v_org,v_actor,'batch',v_job_id,NULL,0);
  IF (v_first->>'processedRows')::integer <> 50 OR (v_first->>'successRows')::integer <> 50 THEN RAISE EXCEPTION 'first_batch_bound_incorrect'; END IF;
  IF public.tenant_import_job_command(v_org,v_actor,'batch',v_job_id,NULL,0) IS DISTINCT FROM v_first THEN RAISE EXCEPTION 'lost_response_replay_changed_receipt'; END IF;
  IF (SELECT count(*) FROM public."Contract" WHERE "organizationId"=v_org) <> 50 THEN RAISE EXCEPTION 'replay_duplicated_business_write'; END IF;

  -- Fail after twenty-five tentative writes in the second fifty-row batch.
  PERFORM set_config('fad154.interrupt_contract','FAD154-' || v_org || '-76',true);
  BEGIN
    PERFORM public.tenant_import_job_command(v_org,v_actor,'batch',v_job_id,NULL,50);
    RAISE EXCEPTION 'injected_interruption_did_not_stop_batch';
  EXCEPTION WHEN system_error THEN
    IF SQLERRM <> 'synthetic_import_interruption' THEN RAISE; END IF;
  END;
  PERFORM set_config('fad154.interrupt_contract','',true);
  IF (SELECT count(*) FROM public."Contract" WHERE "organizationId"=v_org) <> 50
    OR (SELECT jsonb_array_length("rowResults") FROM public."ImportJob" WHERE id=v_job_id) <> 50 THEN
    RAISE EXCEPTION 'interrupted_batch_committed_partial_business_or_receipts';
  END IF;
  v_job := public.tenant_import_job_command(v_org,v_actor,'read',v_job_id);
  IF (v_job->>'processedRows')::integer <> 50 THEN RAISE EXCEPTION 'restart_lost_checkpoint'; END IF;
  FOR v_offset IN 1..9 LOOP
    v_job := public.tenant_import_job_command(v_org,v_actor,'batch',v_job_id,NULL,v_offset*50);
  END LOOP;
  v_import_ms := extract(epoch FROM clock_timestamp()-v_started)*1000;
  IF v_job->>'status' <> 'COMPLETED_WITH_ERRORS' OR (v_job->>'processedRows')::integer <> 500
    OR (v_job->>'successRows')::integer <> 497 OR (v_job->>'errorRows')::integer <> 3
    OR (v_job->>'skippedRows')::integer <> 0 OR NOT (v_job->>'complete')::boolean THEN
    RAISE EXCEPTION 'complete_import_summary_incorrect';
  END IF;
  IF jsonb_array_length(v_job->'rowResults') <> 500 OR (SELECT array_agg((r->>'row')::integer ORDER BY (r->>'row')::integer)
    FROM jsonb_array_elements(v_job->'rowResults') r WHERE r->>'status'='error') IS DISTINCT FROM ARRAY[299,400,450] THEN
    RAISE EXCEPTION 'full_row_error_report_incomplete';
  END IF;
  IF (SELECT count(*) FROM public."Contract" WHERE "organizationId"=v_org) <> 497
    OR (SELECT count(*) FROM public."AuditEvent" WHERE "organizationId"=v_org AND action='register_existing_tenant') <> 497
    OR (SELECT count(*) FROM public."ContractParty" cp JOIN public."Contract" c ON c.id=cp."contractId" WHERE c."organizationId"=v_org) <> 497
    OR (SELECT count(*) FROM public."ContractVersion" cv JOIN public."Contract" c ON c.id=cv."contractId" WHERE c."organizationId"=v_org) <> 497
    OR (SELECT count(*) FROM public."AuditEvent" WHERE "organizationId"=v_org AND action='tenant_import') <> 1 THEN
    RAISE EXCEPTION 'import_business_effects_not_exactly_once';
  END IF;
  IF EXISTS (SELECT 1 FROM public."ImportJob" WHERE id=v_job_id AND ("sourceRows" IS NOT NULL OR "sourceExpiresAt" IS NOT NULL)) THEN
    RAISE EXCEPTION 'terminal_import_retained_source_pii';
  END IF;
  IF public.tenant_import_job_command(v_org,v_actor,'batch',v_job_id,NULL,450) IS DISTINCT FROM v_job THEN RAISE EXCEPTION 'terminal_replay_changed_receipt'; END IF;
  IF public.tenant_import_job_command(v_org,v_actor,'prepare',NULL,v_rows,0)->>'id' IS DISTINCT FROM v_job_id THEN RAISE EXCEPTION 'completed_source_created_second_job'; END IF;
  BEGIN
    PERFORM public.tenant_import_job_command(v_org || '-other',v_actor,'read',v_job_id);
    RAISE EXCEPTION 'cross_organization_job_access_allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.tenant_import_job_command(v_org,v_actor || '-other','read',v_job_id);
    RAISE EXCEPTION 'unprivileged_actor_job_access_allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- New source includes one already occupied, one free, and one invalid unit.
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city)
    VALUES (v_org || '-unit-reconsider',v_org,v_org || '-property','FAD154-NEW','APARTMENT','Testgatan','Teststad');
  SELECT jsonb_agg(jsonb_build_object('firstName','Synthetic','lastName','Reconsider',
    'unitNumber',unit_no,'contractStartDate',CURRENT_DATE::text,'rent',8500) ORDER BY i)
    INTO v_rows FROM unnest(ARRAY['FAD154-1','FAD154-NEW','MISSING']) WITH ORDINALITY AS src(unit_no,i);
  SET LOCAL ROLE service_role;
  v_job := public.tenant_import_job_command(v_org,v_actor,'prepare',NULL,v_rows,0,v_recovery_hash);
  v_job_id := v_job->>'id';
  v_job := public.tenant_import_job_command(v_org,v_actor,'batch',v_job_id,NULL,0);
  v_preserved_receipt := v_job->'rowResults'->1;
  IF v_job->>'skippedRows' <> '1' OR v_job->>'successRows' <> '1' OR v_job->>'errorRows' <> '1' THEN
    RAISE EXCEPTION 'reconsideration_fixture_incorrect';
  END IF;
  IF public.review_tenant_import_source(v_org,v_actor,v_job_id,v_rows,v_recovery_hash,NULL,NULL) IS DISTINCT FROM v_job THEN
    RAISE EXCEPTION 'correction_source_did_not_return_the_saved_result';
  END IF;
  BEGIN
    PERFORM public.review_tenant_import_source(v_org,v_actor,v_job_id,v_rows,repeat('b',64),NULL,NULL);
    RAISE EXCEPTION 'altered_mapping_was_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
  END;
  BEGIN
    PERFORM public.review_tenant_import_source(v_org,v_actor || '-other',v_job_id,v_rows,v_recovery_hash,NULL,NULL);
    RAISE EXCEPTION 'unprivileged_source_recovery_was_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.review_tenant_import_source(v_org,v_actor,v_job_id,v_rows,v_recovery_hash,2,v_attempt);
    RAISE EXCEPTION 'created_row_was_reconsidered';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  v_job := public.review_tenant_import_source(v_org,v_actor,v_job_id,v_rows,v_recovery_hash,1,v_skip_attempt);
  IF v_job->>'skippedRows' <> '1' THEN RAISE EXCEPTION 'occupied_unit_was_created'; END IF;
  RESET ROLE;

  UPDATE public."Contract" SET status='ENDED' WHERE "organizationId"=v_org AND "unitId"=v_org || '-unit-1';
  SET LOCAL ROLE service_role;
  IF public.review_tenant_import_source(v_org,v_actor,v_job_id,v_rows,v_recovery_hash,1,v_skip_attempt) IS DISTINCT FROM v_job THEN
    RAISE EXCEPTION 'old_operation_replay_reran_the_row';
  END IF;
  v_job := public.review_tenant_import_source(v_org,v_actor,v_job_id,v_rows,v_recovery_hash,1,v_attempt);
  IF v_job->>'skippedRows' <> '0' OR v_job->>'successRows' <> '2' OR v_job->'rowResults'->1 IS DISTINCT FROM v_preserved_receipt
    OR v_job->'rowResults'->0->>'status' <> 'created' THEN
    RAISE EXCEPTION 'reconsideration_changes_were_not_limited_to_selected_row';
  END IF;
  IF public.review_tenant_import_source(v_org,v_actor,v_job_id,v_rows,v_recovery_hash,1,v_attempt) IS DISTINCT FROM v_job THEN
    RAISE EXCEPTION 'reconsideration_replay_changed_receipt';
  END IF;
  RESET ROLE;
  IF EXISTS (SELECT 1 FROM public."ImportJob" WHERE id=v_job_id AND ("sourceRows" IS NOT NULL OR "sourceExpiresAt" IS NOT NULL))
    OR (SELECT count(*) FROM public."AuditEvent" WHERE "organizationId"=v_org AND action='tenant_import_row_reconsidered') <> 2
    OR (SELECT count(*) FROM public."Contract" WHERE "organizationId"=v_org) <> 499 THEN
    RAISE EXCEPTION 'reconsideration_retained_private_source_or_replayed_writes';
  END IF;

  -- Cancellation/expiry clears only queued source data, preserving receipts and
  -- created contracts. The same file can begin a fresh explicit job afterwards.
  v_rows := jsonb_build_array(jsonb_build_object('firstName','Synthetic','lastName','Again','unitNumber','missing','contractStartDate',CURRENT_DATE::text,'rent',8500));
  v_job := public.tenant_import_job_command(v_org,v_actor,'prepare',NULL,v_rows,0);
  v_second_id := v_job->>'id';
  v_job := public.tenant_import_job_command(v_org,v_actor,'cancel',v_second_id);
  IF v_job->>'status' <> 'FAILED' OR v_job->>'finishReason' IS DISTINCT FROM 'operator' OR (SELECT "sourceRows" FROM public."ImportJob" WHERE id=v_second_id) IS NOT NULL THEN RAISE EXCEPTION 'cancel_retained_source'; END IF;
  v_job := public.tenant_import_job_command(v_org,v_actor,'prepare',NULL,v_rows,0);
  IF v_job->>'id' = v_second_id THEN RAISE EXCEPTION 'cancelled_source_cannot_start_fresh_job'; END IF;
  UPDATE public."ImportJob" SET "sourceExpiresAt"=clock_timestamp()-interval '1 second' WHERE id=v_job->>'id';
  v_count := public.purge_expired_tenant_import_sources(100);
  IF public.tenant_import_job_command(v_org,v_actor,'read',v_job->>'id')->>'finishReason' IS DISTINCT FROM 'source_expired' THEN RAISE EXCEPTION 'expired_source_reason_missing'; END IF;
  IF v_count < 1 OR EXISTS (SELECT 1 FROM public."ImportJob" WHERE id=v_job->>'id' AND "sourceRows" IS NOT NULL) THEN RAISE EXCEPTION 'expired_source_not_purged'; END IF;

  v_job := public.tenant_import_job_command(v_org,v_actor,'prepare',NULL,v_rows,0);
  v_second_id := v_job->>'id';
  UPDATE public."ImportJob" SET "sourceExpiresAt"=clock_timestamp()-interval '1 second' WHERE id=v_second_id;
  SET LOCAL ROLE service_role;
  v_first := public.tenant_import_job_command(v_org,v_actor,'read',v_second_id);
  v_job := public.tenant_import_job_command(v_org,v_actor,'read',v_second_id);
  RESET ROLE;
  IF v_first IS DISTINCT FROM v_job OR v_job->>'finishReason' IS DISTINCT FROM 'source_expired'
    OR (SELECT count(*) FROM public."AuditEvent" WHERE "organizationId"=v_org AND "entityId"=v_second_id AND action='tenant_import_cancelled') <> 1 THEN
    RAISE EXCEPTION 'repeated_expired_import_read_duplicated_effects';
  END IF;

  IF has_function_privilege('anon','public.preview_tenant_import_rows(text,text,jsonb)','EXECUTE')
    OR has_function_privilege('authenticated','public.tenant_import_job_command(text,text,text,text,jsonb,integer)','EXECUTE')
    OR has_function_privilege('authenticated','public.purge_expired_tenant_import_sources(integer)','EXECUTE') THEN
    RAISE EXCEPTION 'import_rpc_exposed_to_browser_role';
  END IF;
  RAISE NOTICE 'FAD154 SQL acceptance: 500 rows, 497 exactly-once contracts, 3 complete errors, interrupted second batch rolled back, replay and source purge passed; preview_ms=%, import_with_interruption_ms=%', round(v_preview_ms,2),round(v_import_ms,2);
END;
$test$;
ROLLBACK;
