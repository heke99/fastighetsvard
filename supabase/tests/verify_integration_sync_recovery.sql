BEGIN;

-- Real canonical financial writes, snapshots and receipts; everything rolls
-- back. No external provider, email or production fixture is involved.
DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  actor_auth uuid := gen_random_uuid();
  person_id text;
  connection_id text;
  job_id text;
  invoice_item text;
  payment_item text;
  old_claim uuid;
  claim uuid;
  job jsonb;
  first_result jsonb;
  result jsonb;
  invoice_args jsonb;
  payment_args jsonb;
  audit_args jsonb;
  successful_at timestamp;
  invoice_data jsonb := '{"externalId":"invoice","externalCustomerId":"customer","invoiceNumber":"RECOVERY-1",
    "invoiceDate":"2026-11-01","dueDate":"2026-11-15","status":"sent","totalAmount":1000,"paidAmount":0,"currency":"EUR","lines":[]}';
  payment_data jsonb := '{"externalId":"payment","externalInvoiceId":"invoice","amount":500,"currency":"EUR","paidAt":"2026-11-15"}';
BEGIN
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  INSERT INTO public."Organization" (id,name,"legalName") VALUES (org_id,'Sync recovery fixture','Synthetic test AB');
  INSERT INTO public."Brand" (id,"organizationId",name,slug,"legalDisplayName","isPrimary")
    VALUES (org_id||'-brand',org_id,'Synthetic',org_id,'Synthetic test AB',true);
  INSERT INTO auth.users(id,email) VALUES(actor_auth,org_id||'@example.invalid');
  INSERT INTO public."User"(id,"authUserId","organizationId",email,"isActive")
    VALUES(org_id||'-actor',actor_auth,org_id,org_id||'@example.invalid',true);
  INSERT INTO public."Person"("organizationId","firstName","lastName") VALUES(org_id,'Synthetic','Customer') RETURNING id INTO person_id;
  INSERT INTO public."IntegrationConnection"("organizationId",provider,name,settings)
    VALUES(org_id,'mock','Recovery test','{}') RETURNING id INTO connection_id;

  job:=public.enqueue_integration_sync_job(org_id,connection_id,'full',org_id||'-actor');
  job_id:=job->>'id';
  result:=public.enqueue_integration_sync_job(org_id,connection_id,'invoices',org_id||'-actor');
  IF result->>'id' IS DISTINCT FROM job_id OR result->>'alreadyQueued' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'overlapping_connection_sync_created'; END IF;
  job:=public.claim_integration_sync_job(org_id,job_id);
  old_claim:=(job->>'claimToken')::uuid;
  IF public.claim_integration_sync_job(org_id,job_id) IS NOT NULL THEN RAISE EXCEPTION 'live_lease_reclaimed'; END IF;

  -- Process dies before the first row. The next worker gets a different fence.
  UPDATE public."IntegrationSyncJob" SET "leaseUntil"=clock_timestamp()-interval '1 second' WHERE id=job_id;
  job:=public.claim_integration_sync_job(org_id,job_id);
  claim:=(job->>'claimToken')::uuid;
  IF claim IS NULL OR claim=old_claim THEN RAISE EXCEPTION 'expired_job_not_reclaimed'; END IF;
  BEGIN
    PERFORM public.append_integration_sync_page(job_id,old_claim,'customers',NULL,NULL,'[]');
    RAISE EXCEPTION 'stale_worker_appended_page';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  PERFORM public.append_integration_sync_page(job_id,claim,'customers',NULL,NULL,'[]');
  PERFORM public.append_integration_sync_page(job_id,claim,'invoices',NULL,NULL,jsonb_build_array(invoice_data));
  -- Response loss on a page append must not append rows twice.
  PERFORM public.append_integration_sync_page(job_id,claim,'invoices',NULL,NULL,jsonb_build_array(invoice_data));
  PERFORM public.append_integration_sync_page(job_id,claim,'payments',NULL,NULL,jsonb_build_array(payment_data));
  SELECT id INTO invoice_item FROM public."IntegrationSyncItem" WHERE "jobId"=job_id AND domain='invoices';
  SELECT id INTO payment_item FROM public."IntegrationSyncItem" WHERE "jobId"=job_id AND domain='payments';
  IF (SELECT count(*) FROM public."IntegrationSyncItem" WHERE "jobId"=job_id)<>2 THEN RAISE EXCEPTION 'source_page_replay_duplicated_rows'; END IF;

  invoice_args:=jsonb_build_object('p_organization_id',org_id,'p_external_system','mock','p_entity_type','invoice',
    'p_external_id','invoice','p_person_id',person_id,'p_status','SENT','p_invoice',invoice_data,
    'p_source_version','1','p_source_updated_at','2026-11-15T00:00:00');
  UPDATE public."IntegrationConnection" SET settings='{"changed":true}' WHERE id=connection_id;
  BEGIN
    PERFORM public.execute_integration_sync_command(job_id,claim,invoice_item,'invoice:one','persist_invoice',invoice_args);
    RAISE EXCEPTION 'changed_source_reinterpreted_saved_snapshot';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  IF EXISTS(SELECT 1 FROM public."Invoice" WHERE "organizationId"=org_id) THEN RAISE EXCEPTION 'source_change_mutated_domain'; END IF;
  UPDATE public."IntegrationConnection" SET settings='{}' WHERE id=connection_id;
  first_result:=public.execute_integration_sync_command(job_id,claim,invoice_item,'invoice:one','persist_invoice',invoice_args);
  IF first_result->>'status' IS DISTINCT FROM 'created' THEN RAISE EXCEPTION 'invoice_command_not_committed'; END IF;

  -- Domain COMMIT succeeded but the HTTP result/item acknowledgement was lost.
  old_claim:=claim;
  UPDATE public."IntegrationSyncJob" SET "leaseUntil"=clock_timestamp()-interval '1 second' WHERE id=job_id;
  job:=public.claim_integration_sync_job(org_id,job_id); claim:=(job->>'claimToken')::uuid;
  result:=public.execute_integration_sync_command(job_id,claim,invoice_item,'invoice:one','persist_invoice',invoice_args);
  IF result IS DISTINCT FROM first_result OR (SELECT count(*) FROM public."Invoice" WHERE "organizationId"=org_id)<>1 THEN
    RAISE EXCEPTION 'lost_response_did_not_replay_original_committed_result'; END IF;
  BEGIN
    PERFORM public.execute_integration_sync_command(job_id,old_claim,invoice_item,'invoice:one','persist_invoice',invoice_args);
    RAISE EXCEPTION 'stale_worker_replayed_domain_command';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.finish_integration_sync_item(job_id,old_claim,invoice_item,'updated');
    RAISE EXCEPTION 'stale_worker_changed_item_result';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.execute_integration_sync_command(job_id,claim,invoice_item,'invoice:one','persist_invoice',invoice_args||'{"p_source_version":"2"}');
    RAISE EXCEPTION 'receipt_identity_accepted_changed_command';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.execute_integration_sync_command(job_id,claim,invoice_item,'invoice:wrong-org','persist_invoice',invoice_args||'{"p_organization_id":"foreign"}');
    RAISE EXCEPTION 'cross_organization_command_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  payment_args:=jsonb_build_object('p_organization_id',org_id,'p_external_system','mock','p_external_payment_id','payment',
    'p_external_invoice_id','invoice','p_amount',500,'p_currency','EUR','p_paid_at','2026-11-15T00:00:00',
    'p_source_updated_at','2026-11-15T00:00:00');
  first_result:=public.execute_integration_sync_command(job_id,claim,payment_item,'payment:one','apply_payment',payment_args);
  result:=public.execute_integration_sync_command(job_id,claim,payment_item,'payment:one','apply_payment',payment_args);
  IF first_result->>'status' IS DISTINCT FROM 'created' OR result IS DISTINCT FROM first_result
    OR (SELECT count(*) FROM public."Payment" WHERE "organizationId"=org_id)<>1
    OR (SELECT count(*) FROM public."PaymentAllocation" a JOIN public."Payment" p ON p.id=a."paymentId" WHERE p."organizationId"=org_id)<>1 THEN
    RAISE EXCEPTION 'payment_receipt_not_atomic'; END IF;
  audit_args:=jsonb_build_object('organizationId',org_id,'action','sync_recovery_test','entityType','invoice','entityId',first_result->>'invoiceId','actorType','system');
  PERFORM public.execute_integration_sync_command(job_id,claim,payment_item,'audit:one','audit',audit_args);
  PERFORM public.execute_integration_sync_command(job_id,claim,payment_item,'audit:one','audit',audit_args);
  IF (SELECT count(*) FROM public."AuditEvent" WHERE "organizationId"=org_id AND action='sync_recovery_test')<>1 THEN
    RAISE EXCEPTION 'audit_response_loss_duplicated_event'; END IF;
  PERFORM public.finish_integration_sync_item(job_id,claim,invoice_item,'created');
  PERFORM public.finish_integration_sync_item(job_id,claim,invoice_item,'created');
  PERFORM public.finish_integration_sync_item(job_id,claim,payment_item,'created');
  job:=public.settle_integration_sync_job(job_id,claim);
  IF job->>'status' IS DISTINCT FROM 'COMPLETED' OR (job->>'itemsProcessed')::integer<>2 OR (job->>'itemsCreated')::integer<>2
    OR EXISTS(SELECT 1 FROM public."IntegrationSyncItem" WHERE "jobId"=job_id AND payload IS NOT NULL)
    OR public.claim_integration_sync_job(org_id,job_id) IS NOT NULL THEN
    RAISE EXCEPTION 'completed_job_counts_or_recovery_payload_incorrect'; END IF;
  SELECT "lastSyncAt" INTO successful_at FROM public."IntegrationConnection" WHERE id=connection_id;
  IF successful_at IS NULL THEN RAISE EXCEPTION 'clean_completion_did_not_advance_timestamp'; END IF;
  -- A crash after final job COMMIT requires no work: the terminal job is not reclaimed.
  IF public.claim_integration_sync_job(org_id,job_id) IS NOT NULL THEN RAISE EXCEPTION 'terminal_job_reprocessed'; END IF;

  -- A newly requested sync reconciles an already imported invoice and keeps an
  -- independent failed domain visible without erasing successful row receipts.
  job:=public.enqueue_integration_sync_job(org_id,connection_id,'full',org_id||'-actor'); job_id:=job->>'id';
  job:=public.claim_integration_sync_job(org_id,job_id); claim:=(job->>'claimToken')::uuid;
  PERFORM public.append_integration_sync_page(job_id,claim,'customers',NULL,NULL,'[]');
  PERFORM public.append_integration_sync_page(job_id,claim,'invoices',NULL,NULL,jsonb_build_array(invoice_data));
  SELECT id INTO invoice_item FROM public."IntegrationSyncItem" WHERE "jobId"=job_id AND domain='invoices';
  result:=public.execute_integration_sync_command(job_id,claim,invoice_item,'invoice:one','persist_invoice',invoice_args);
  IF result->>'status' NOT IN ('updated','skipped') OR (SELECT count(*) FROM public."Invoice" WHERE "organizationId"=org_id)<>1 THEN
    RAISE EXCEPTION 'new_job_did_not_reconcile_existing_invoice'; END IF;
  PERFORM public.finish_integration_sync_item(job_id,claim,invoice_item,result->>'status');
  PERFORM public.fail_integration_sync_phase(job_id,claim,'payments','invalid_source_page',true);
  job:=public.settle_integration_sync_job(job_id,claim);
  IF job->>'status' IS DISTINCT FROM 'COMPLETED_WITH_ERRORS' OR (job->>'itemsProcessed')::integer<>1
    OR (SELECT "lastSyncAt" FROM public."IntegrationConnection" WHERE id=connection_id) IS DISTINCT FROM successful_at THEN
    RAISE EXCEPTION 'partial_failure_lost_completed_domain_or_advanced_success'; END IF;
  IF job->'log' ? 'sourceFingerprint' OR (job->'log')::text LIKE '%lastPageHash%' THEN RAISE EXCEPTION 'private_checkpoint_exposed_in_admin_log'; END IF;
  job:=public.resume_integration_sync_job(org_id,job_id,org_id||'-actor');
  IF job->'checkpoint'->'invoices'->>'state' IS DISTINCT FROM 'LOADED'
    OR NOT EXISTS(SELECT 1 FROM public."IntegrationSyncItem" WHERE id=invoice_item AND state='DONE' AND payload IS NULL) THEN
    RAISE EXCEPTION 'resume_reset_successful_work'; END IF;
  job:=public.claim_integration_sync_job(org_id,job_id); claim:=(job->>'claimToken')::uuid;
  PERFORM public.append_integration_sync_page(job_id,claim,'payments',NULL,NULL,'[]');
  job:=public.settle_integration_sync_job(job_id,claim);
  IF job->>'status' IS DISTINCT FROM 'COMPLETED' THEN RAISE EXCEPTION 'resumed_domain_not_completed'; END IF;

  -- Setup/transport retries are bounded and delayed, even before the first page.
  job:=public.enqueue_integration_sync_job(org_id,connection_id,'customers',org_id||'-actor'); job_id:=job->>'id';
  FOR attempt IN 1..5 LOOP
    job:=public.claim_integration_sync_job(org_id,job_id); claim:=(job->>'claimToken')::uuid;
    job:=public.settle_integration_sync_job(job_id,claim,'source_unavailable');
    IF attempt<5 AND (job->>'status'<>'PENDING' OR public.claim_integration_sync_job(org_id,job_id) IS NOT NULL) THEN
      RAISE EXCEPTION 'worker_retry_backoff_missing'; END IF;
    UPDATE public."IntegrationSyncJob" SET "nextAttemptAt"=clock_timestamp()-interval '1 second' WHERE id=job_id;
  END LOOP;
  IF job->>'status' IS DISTINCT FROM 'FAILED' THEN RAISE EXCEPTION 'setup_retries_not_bounded'; END IF;

  INSERT INTO public."IntegrationSyncJob"(id,"organizationId","connectionId","jobType",status,"itemsProcessed","createdAt","startedAt") VALUES
    (org_id||'-legacy-running',org_id,connection_id,'full','RUNNING',7,clock_timestamp()-interval '25 hours',clock_timestamp()-interval '25 hours'),
    (org_id||'-legacy-queued',org_id,connection_id,'full','PENDING',0,clock_timestamp()-interval '25 hours',NULL),
    (org_id||'-legacy-recent',org_id,connection_id,'full','RUNNING',3,clock_timestamp()-interval '1 hour',clock_timestamp()-interval '1 hour');
  PERFORM public.claim_integration_sync_job(org_id,NULL);
  IF NOT EXISTS(SELECT 1 FROM public."IntegrationSyncJob" WHERE id=org_id||'-legacy-running' AND status='FAILED' AND "itemsProcessed"=7)
    OR NOT EXISTS(SELECT 1 FROM public."IntegrationSyncJob" WHERE id=org_id||'-legacy-queued' AND status='FAILED')
    OR NOT EXISTS(SELECT 1 FROM public."IntegrationSyncJob" WHERE id=org_id||'-legacy-recent' AND status='RUNNING' AND "itemsProcessed"=3)
    OR (SELECT count(*) FROM public."AuditEvent" WHERE "organizationId"=org_id AND action='integration_sync_retired' AND "actorType"='system')<>2 THEN
    RAISE EXCEPTION 'legacy_retirement_not_bounded_to_stale_status_or_actor_incorrect'; END IF;

  IF has_table_privilege('authenticated','public."IntegrationSyncItem"','SELECT')
    OR has_table_privilege('anon','public."IntegrationSyncItem"','SELECT')
    OR has_table_privilege('service_role','public."IntegrationSyncItem"','UPDATE')
    OR has_function_privilege('authenticated','public.execute_integration_sync_command(text,uuid,text,text,text,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'sync_recovery_data_or_write_boundary_exposed'; END IF;
END
$test$;

DO $volume$
DECLARE
  org_id text:=gen_random_uuid()::text;
  connection_id text;
  person_id text;
  actor_auth uuid:=gen_random_uuid();
  job jsonb;
  job_id text;
  claim uuid;
  rows jsonb;
  item record;
  started_at timestamptz:=clock_timestamp();
BEGIN
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  INSERT INTO public."Organization"(id,name,"legalName") VALUES(org_id,'500 row fixture','Synthetic test AB');
  INSERT INTO public."Person"("organizationId","firstName","lastName") VALUES(org_id,'Synthetic','Customer') RETURNING id INTO person_id;
  INSERT INTO auth.users(id,email) VALUES(actor_auth,org_id||'@example.invalid');
  INSERT INTO public."User"(id,"authUserId","organizationId",email) VALUES(org_id||'-actor',actor_auth,org_id,org_id||'@example.invalid');
  INSERT INTO public."IntegrationConnection"("organizationId",provider,name,settings) VALUES(org_id,'mock','Volume fixture','{}') RETURNING id INTO connection_id;
  job:=public.enqueue_integration_sync_job(org_id,connection_id,'customers',org_id||'-actor'); job_id:=job->>'id';
  job:=public.claim_integration_sync_job(org_id,job_id); claim:=(job->>'claimToken')::uuid;
  FOR page IN 0..9 LOOP
    SELECT jsonb_agg(jsonb_build_object('externalId','volume-'||n,'name','Synthetic '||n) ORDER BY n) INTO rows
      FROM generate_series(page*50+1,(page+1)*50) n;
    PERFORM public.append_integration_sync_page(job_id,claim,'customers',CASE WHEN page=0 THEN NULL ELSE (page*50)::text END,
      CASE WHEN page=9 THEN NULL ELSE ((page+1)*50)::text END,rows);
    FOR item IN SELECT id,"externalId" FROM public."IntegrationSyncItem" WHERE "jobId"=job_id AND state='PENDING' ORDER BY id LOOP
      PERFORM public.execute_integration_sync_command(job_id,claim,item.id,'reference','customer_reference',
        jsonb_build_object('p_organization_id',org_id,'p_external_system','mock','p_external_id',item."externalId",'p_person_id',person_id));
      PERFORM public.finish_integration_sync_item(job_id,claim,item.id,'updated');
    END LOOP;
    IF page=4 THEN
      UPDATE public."IntegrationSyncJob" SET "leaseUntil"=clock_timestamp()-interval '1 second' WHERE id=job_id;
      job:=public.claim_integration_sync_job(org_id,job_id); claim:=(job->>'claimToken')::uuid;
      IF job->'checkpoint'->'customers'->>'cursor' IS DISTINCT FROM '250' THEN RAISE EXCEPTION 'volume_checkpoint_lost'; END IF;
    END IF;
  END LOOP;
  job:=public.settle_integration_sync_job(job_id,claim);
  IF job->>'status' IS DISTINCT FROM 'COMPLETED' OR (job->>'itemsTotal')::integer<>500 OR (job->>'itemsProcessed')::integer<>500
    OR (SELECT count(*) FROM public."ExternalReference" WHERE "organizationId"=org_id)<>500
    OR EXISTS(SELECT 1 FROM public."IntegrationSyncItem" WHERE "jobId"=job_id AND payload IS NOT NULL) THEN
    RAISE EXCEPTION '500_row_recovery_not_exact'; END IF;
  RAISE NOTICE 'sync recovery: 500 rows, 10 durable pages, one mid-run reclaim, elapsed=%',clock_timestamp()-started_at;

  -- Failed raw payload and provider checkpoint are retained only for recovery.
  job:=public.enqueue_integration_sync_job(org_id,connection_id,'customers',org_id||'-actor');job_id:=job->>'id';
  job:=public.claim_integration_sync_job(org_id,job_id);claim:=(job->>'claimToken')::uuid;
  PERFORM public.append_integration_sync_page(job_id,claim,'customers',NULL,NULL,'[{"externalId":"bad","name":"Synthetic"}]');
  SELECT id INTO item FROM public."IntegrationSyncItem" WHERE "jobId"=job_id;
  PERFORM public.finish_integration_sync_item(job_id,claim,item.id,NULL,'invalid_source_row');
  job:=public.settle_integration_sync_job(job_id,claim);
  IF job->>'status' IS DISTINCT FROM 'COMPLETED_WITH_ERRORS' THEN RAISE EXCEPTION 'failed_row_status_incorrect'; END IF;
  UPDATE public."IntegrationSyncJob" SET "finishedAt"=clock_timestamp()-interval '31 days' WHERE id=job_id;
  PERFORM public.claim_integration_sync_job(org_id,NULL);
  IF EXISTS(SELECT 1 FROM public."IntegrationSyncItem" WHERE "jobId"=job_id AND payload IS NOT NULL)
    OR (SELECT checkpoint->>'expired' FROM public."IntegrationSyncJob" WHERE id=job_id) IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'expired_recovery_payload_not_purged'; END IF;
  BEGIN
    PERFORM public.resume_integration_sync_job(org_id,job_id,org_id||'-actor');
    RAISE EXCEPTION 'expired_payload_recovery_was_permitted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
END
$volume$;

SET LOCAL ROLE service_role;
SELECT count(*) FROM public."IntegrationSyncItem";
RESET ROLE;
ROLLBACK;
