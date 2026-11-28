-- A lost API receipt cannot authorize a duplicate domain write.
BEGIN;
DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  record_id text;
  replayed boolean;
BEGIN
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  INSERT INTO public."Organization"(id,name,"legalName") VALUES(org_id,'Fixture','Fixture AB');
  SELECT "recordId" INTO record_id FROM public.claim_idempotent_operation(org_id,'api_key',org_id||'-key','api:POST:/fixture','receipt','hash',120);
  PERFORM public.mark_idempotent_operation_uncertain(record_id,201,'{"created":true}'::jsonb,'fixture');
  IF NOT EXISTS(SELECT 1 FROM public."OperationIdempotency" WHERE id=record_id AND status='UNCERTAIN') THEN
    RAISE EXCEPTION 'uncertain_receipt_missing';
  END IF;
  BEGIN
    PERFORM public.claim_idempotent_operation(org_id,'api_key',org_id||'-key','api:POST:/fixture','receipt','hash',120);
    RAISE EXCEPTION 'uncertain_receipt_replayed';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    IF SQLERRM <> 'operation_outcome_uncertain' THEN RAISE; END IF;
  END;
  SELECT "recordId" INTO record_id FROM public.claim_idempotent_operation(org_id,'api_key',org_id||'-key','api:POST:/fixture','lease','hash',120);
  UPDATE public."OperationIdempotency" SET "leaseExpiresAt"=CURRENT_TIMESTAMP - interval '1 second' WHERE id=record_id;
  BEGIN
    PERFORM public.claim_idempotent_operation(org_id,'api_key',org_id||'-key','api:POST:/fixture','lease','hash',120);
    RAISE EXCEPTION 'expired_api_lease_replayed';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    IF SQLERRM <> 'operation_outcome_uncertain' THEN RAISE; END IF;
  END;
  SELECT "recordId" INTO record_id FROM public.claim_idempotent_operation(org_id,'api_key',org_id||'-key','api:POST:/fixture','completed','hash',120);
  PERFORM public.complete_idempotent_operation(record_id,201,'{"created":true}'::jsonb);
  PERFORM public.mark_idempotent_operation_uncertain(record_id,201,'{"created":true}'::jsonb,'lost response');
  SELECT "isReplay" INTO replayed FROM public.claim_idempotent_operation(org_id,'api_key',org_id||'-key','api:POST:/fixture','completed','hash',120);
  IF replayed IS DISTINCT FROM true THEN RAISE EXCEPTION 'completed_receipt_not_replayed'; END IF;
  SELECT "recordId" INTO record_id FROM public.claim_idempotent_operation(org_id,'api_key',org_id||'-key','api:POST:/fixture','retryable','hash',120);
  PERFORM public.fail_idempotent_operation(record_id,'batch_incomplete');
  SELECT "isReplay" INTO replayed FROM public.claim_idempotent_operation(org_id,'api_key',org_id||'-key','api:POST:/fixture','retryable','hash',120);
  IF replayed IS DISTINCT FROM false THEN RAISE EXCEPTION 'explicit_retryable_batch_not_reclaimed'; END IF;
END
$test$;
ROLLBACK;
