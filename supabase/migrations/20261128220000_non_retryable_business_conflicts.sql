BEGIN;

-- A deliberate stale-state conflict is not a PostgreSQL serialization failure.
-- PostgREST retries 40001 and can loop indefinitely; PT409 returns HTTP 409.
-- https://supabase.com/kb/troubleshooting/high-cpu-and-infinite-transaction-retries-when-using-custom-error-codes-in-rpc-functions-77326b
-- Change only these catalog-verified statements in these exact signatures.
-- Genuine engine serialization errors remain 40001; no exception is intercepted.
DO $migration$
DECLARE
  target record;
  function_id regprocedure;
  definition text;
  previous_statement text;
  replacement_statement text;
  occurrence_count integer;
  before_metadata jsonb;
  after_metadata jsonb;
BEGIN
  FOR target IN SELECT * FROM (VALUES
    ('public.change_application_status(text,"ApplicationStatus","ApplicationStatus",text)', 'optimistic_lock_conflict', 1, ' = '),
    ('public.change_contract_status(text,"ContractStatus","ContractStatus",text)', 'optimistic_lock_conflict', 1, ' = '),
    ('public.change_listing_status(text,"ListingStatus","ListingStatus")', 'optimistic_lock_conflict', 1, ' = '),
    ('public.claim_invitation(text,uuid)', 'invitation_claim_race_lost', 1, ' = '),
    ('public.complete_move_in(text,jsonb,integer)', 'optimistic_lock_conflict', 1, ' = '),
    ('public.confirm_contract_termination(text,integer,text)', 'optimistic_lock_conflict', 1, ' = '),
    ('public.create_contract_version(text,jsonb,text,integer)', 'optimistic_lock_conflict', 1, ' = '),
    ('public.edit_listing_record(text,text,text,text,jsonb)', 'optimistic_lock_conflict', 3, '='),
    ('public.edit_listing_record_versioned(text,text,text,text,jsonb)', 'property_photo_stage_expired', 1, ' = '),
    ('public.reorder_listing_media(text,text,text,text[],text[])', 'optimistic_lock_conflict', 1, ' = '),
    ('public.run_admin_move_workflow(text,text,integer,jsonb)', 'optimistic_lock_conflict', 1, ' = '),
    ('public.send_rental_offer(text,timestamp without time zone,integer)', 'optimistic_lock_conflict', 1, ' = '),
    ('public.submit_rental_application(text,text,jsonb,text,text)', 'optimistic_lock_conflict', 1, ' = ')
  ) AS expected(signature, message, occurrences, assignment)
  LOOP
    function_id := to_regprocedure(target.signature);
    IF function_id IS NULL THEN
      RAISE EXCEPTION 'business_conflict_function_missing: %', target.signature;
    END IF;
    definition := pg_get_functiondef(function_id);
    previous_statement := format('RAISE EXCEPTION %L USING ERRCODE%s%L;', target.message, target.assignment, '40001');
    replacement_statement := format('RAISE EXCEPTION %L USING ERRCODE%s%L;', target.message, target.assignment, 'PT409');
    occurrence_count := (length(definition) - length(replace(definition, previous_statement, ''))) / length(previous_statement);
    IF occurrence_count <> target.occurrences THEN
      RAISE EXCEPTION 'business_conflict_definition_changed: % expected %, found %', target.signature, target.occurrences, occurrence_count;
    END IF;
    SELECT jsonb_build_object('owner', proowner, 'acl', proacl, 'definer', prosecdef,
      'config', proconfig, 'volatility', provolatile, 'parallel', proparallel,
      'strict', proisstrict, 'leakproof', proleakproof,
      'arguments', pg_get_function_arguments(oid), 'result', pg_get_function_result(oid))
      INTO before_metadata FROM pg_proc WHERE oid = function_id;
    definition := replace(definition, previous_statement, replacement_statement);
    IF position('40001' IN definition) <> 0 THEN
      RAISE EXCEPTION 'business_conflict_unexpected_serialization_code: %', target.signature;
    END IF;
    EXECUTE definition;
    SELECT jsonb_build_object('owner', proowner, 'acl', proacl, 'definer', prosecdef,
      'config', proconfig, 'volatility', provolatile, 'parallel', proparallel,
      'strict', proisstrict, 'leakproof', proleakproof,
      'arguments', pg_get_function_arguments(oid), 'result', pg_get_function_result(oid))
      INTO after_metadata FROM pg_proc WHERE oid = function_id;
    IF before_metadata IS DISTINCT FROM after_metadata THEN
      RAISE EXCEPTION 'business_conflict_function_metadata_changed: %', target.signature;
    END IF;
  END LOOP;
END;
$migration$;

NOTIFY pgrst, 'reload schema';
COMMIT;
