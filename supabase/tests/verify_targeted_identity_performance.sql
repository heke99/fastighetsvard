-- FAD-157: disposable, measured before/after evidence for an actual canonical
-- query. Run through the normal CI SQL suite, never against production.
-- Only the two candidate indexes are removed/rebuilt, inside this rollback.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '120s';
SET LOCAL jit = off;

CREATE TEMP TABLE fad157_measurements (
  phase text NOT NULL,
  operation text NOT NULL,
  sample integer NOT NULL,
  elapsed_ms numeric NOT NULL,
  plan jsonb
) ON COMMIT DROP;

DO $performance$
DECLARE
  org_id text := 'fad157-' || gen_random_uuid()::text;
  write_org text := org_id || '-writes';
  email_index text;
  number_index text;
  phase text;
  operation text;
  sample integer;
  n integer;
  query text;
  query_plan jsonb;
  started timestamptz;
  elapsed numeric;
  actual jsonb;
  target_email text := 'synthetic-50000@example.invalid';
  target_number text := '900000050000';
BEGIN
  PERFORM set_config('fad157.org', org_id, true);
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  INSERT INTO public."Organization" (id, name, "legalName")
  VALUES (org_id, 'Synthetic identity performance', 'Synthetic test'),
    (write_org, 'Synthetic write performance', 'Synthetic test');
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName", email, "personalNumber")
  SELECT org_id || '-person-' || i, org_id, 'Synthetic', 'Person ' || i,
    'synthetic-' || i || '@example.invalid',
    substr('9000' || lpad(i::text, 8, '0'), 1, 8) || '-' ||
      substr('9000' || lpad(i::text, 8, '0'), 9, 4)
  FROM generate_series(1, 50000) i;

  SELECT pg_get_indexdef('public."Person_organization_normalized_email_idx"'::regclass)
    INTO email_index;
  SELECT pg_get_indexdef('public."Person_organization_normalized_number_idx"'::regclass)
    INTO number_index;
  DROP INDEX public."Person_organization_normalized_email_idx";
  DROP INDEX public."Person_organization_normalized_number_idx";

  FOREACH phase IN ARRAY ARRAY['without_indexes', 'with_indexes'] LOOP
    IF phase = 'with_indexes' THEN
      EXECUTE email_index;
      EXECUTE number_index;
    END IF;
    ANALYZE public."Person";

    -- This is the resolver's inner query, including the canonical projection
    -- and normalized OR. No planner hints or disabling of scans are used.
    FOREACH operation IN ARRAY ARRAY['both', 'email', 'number', 'missing'] LOOP
      query := format($query$
        SELECT p.id, p."firstName", p."lastName", ids.email, ids.number
        FROM public."Person" p
        CROSS JOIN LATERAL (
          SELECT NULLIF(lower(trim(p.email)), '') AS email,
            NULLIF(regexp_replace(COALESCE(p."personalNumber", ''), '[^0-9]', '', 'g'), '') AS number
        ) ids
        WHERE p."organizationId" = %L
          AND (lower(btrim(p.email)) = %L OR ids.number = %L)
      $query$, org_id,
        CASE WHEN operation = 'number' THEN NULL
          WHEN operation = 'missing' THEN 'absent@example.invalid' ELSE target_email END,
        CASE WHEN operation = 'email' THEN NULL
          WHEN operation = 'missing' THEN '999999999999' ELSE target_number END);
      FOR sample IN 0..5 LOOP
        EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || query INTO query_plan;
        IF (query_plan->0->'Plan'->>'Actual Rows')::integer IS DISTINCT FROM
          (CASE WHEN operation = 'missing' THEN 0 ELSE 1 END) THEN
          RAISE EXCEPTION 'identity_explain_returned_wrong_number_of_rows';
        END IF;
        -- Exclude the warm-up, but preserve all five subsequent measurements.
        IF sample > 0 THEN
          INSERT INTO fad157_measurements VALUES
            (phase, 'read_' || operation, sample,
             (query_plan->0->>'Execution Time')::numeric, query_plan);
        END IF;
      END LOOP;
    END LOOP;

    -- Also time the real security-definer resolver, not just copied SQL. Both
    -- phases execute the same installed function and preserve its guard.
    FOR sample IN 1..50 LOOP
      n := 50001 - sample;
      started := clock_timestamp();
      actual := public.resolve_tenant_import_identity(org_id,
        ' SYNTHETIC-' || n || '@EXAMPLE.INVALID ', '9000' || lpad(n::text, 8, '0'));
      elapsed := extract(epoch FROM (clock_timestamp() - started)) * 1000;
      IF actual->>'id' IS DISTINCT FROM org_id || '-person-' || n THEN
        RAISE EXCEPTION 'real_resolver_result_changed';
      END IF;
      INSERT INTO fad157_measurements VALUES (phase, 'resolver', sample, elapsed, NULL);
    END LOOP;

    -- 500 inserts and 500 identity-changing updates are real writes, with all
    -- existing indexes, FK checks and triggers. Each measured sample rolls back
    -- through its own subtransaction so the logical fixture stays identical.
    FOREACH operation IN ARRAY ARRAY['insert_500', 'update_500'] LOOP
      FOR sample IN 0..5 LOOP
        IF operation = 'insert_500' THEN
          query := format($query$
            INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName", email, "personalNumber")
            SELECT %L || '-write-' || i, %L, 'Synthetic', 'Write ' || i,
              'write-' || i || '@example.invalid', '9100' || lpad(i::text, 8, '0')
            FROM generate_series(1, 500) i RETURNING id
          $query$, org_id, write_org);
        ELSE
          query := format($query$
            UPDATE public."Person" SET email = 'changed-' || email,
              "personalNumber" = '92' || substr("personalNumber", 3)
            WHERE "organizationId" = %L AND id IN (
              SELECT %L || '-person-' || i FROM generate_series(1, 500) i
            ) RETURNING id
          $query$, org_id, org_id);
        END IF;
        BEGIN
          EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, WAL, FORMAT JSON) ' || query INTO query_plan;
          IF (query_plan->0->'Plan'->>'Actual Rows')::integer IS DISTINCT FROM 500 THEN
            RAISE EXCEPTION 'write_measurement_did_not_write_500_rows';
          END IF;
          RAISE EXCEPTION 'rollback_measured_write' USING ERRCODE = 'P1570';
        EXCEPTION WHEN SQLSTATE 'P1570' THEN
          IF SQLERRM <> 'rollback_measured_write' THEN RAISE; END IF;
        END;
        IF sample > 0 THEN
          INSERT INTO fad157_measurements VALUES
            (phase, operation, sample, (query_plan->0->>'Execution Time')::numeric, query_plan);
        END IF;
      END LOOP;
    END LOOP;
    IF (SELECT count(*) FROM public."Person" WHERE "organizationId" = org_id) <> 50000
       OR EXISTS (SELECT 1 FROM public."Person" WHERE "organizationId" = write_org)
       OR EXISTS (SELECT 1 FROM public."Person" WHERE "organizationId" = org_id AND email LIKE 'changed-%') THEN
      RAISE EXCEPTION 'performance_write_sample_was_not_rolled_back';
    END IF;
  END LOOP;
END
$performance$;

CREATE TEMP VIEW fad157_summary AS
SELECT phase, operation, count(*) AS samples,
  round(avg(elapsed_ms), 3) AS mean_ms,
  percentile_cont(0.5) WITHIN GROUP (ORDER BY elapsed_ms) AS median_ms,
  percentile_cont(0.95) WITHIN GROUP (ORDER BY elapsed_ms) AS p95_ms,
  avg(COALESCE((plan->0->'Plan'->>'Shared Hit Blocks')::numeric, 0)
    + COALESCE((plan->0->'Plan'->>'Shared Read Blocks')::numeric, 0)) AS shared_blocks,
  avg(COALESCE((plan->0->'Plan'->>'WAL Bytes')::numeric, 0)) AS wal_bytes
FROM fad157_measurements GROUP BY phase, operation;

DO $budget$
DECLARE
  operation_name text;
  before_cost record;
  after_cost record;
BEGIN
  FOREACH operation_name IN ARRAY ARRAY['read_both', 'read_email', 'read_number', 'read_missing'] LOOP
    SELECT * INTO before_cost FROM fad157_summary WHERE phase = 'without_indexes' AND operation = operation_name;
    SELECT * INTO after_cost FROM fad157_summary WHERE phase = 'with_indexes' AND operation = operation_name;
    -- Buffers are stable under CI scheduling noise: require at least a 4x
    -- reduction on each real query shape, and report latency separately.
    IF before_cost.shared_blocks < 100 OR after_cost.shared_blocks * 4 >= before_cost.shared_blocks THEN
      RAISE EXCEPTION 'identity_read_buffer_improvement_missing: % before=% after=%',
        operation_name, before_cost.shared_blocks, after_cost.shared_blocks;
    END IF;
  END LOOP;
  IF EXISTS (
    SELECT 1 FROM fad157_measurements WHERE phase = 'with_indexes'
      AND operation IN ('read_both', 'read_missing') AND (
        plan::text NOT LIKE '%Person_organization_normalized_email_idx%'
        OR plan::text NOT LIKE '%Person_organization_normalized_number_idx%'
      )
  ) THEN RAISE EXCEPTION 'normalized_or_does_not_use_both_candidate_indexes'; END IF;

  FOREACH operation_name IN ARRAY ARRAY['insert_500', 'update_500'] LOOP
    SELECT * INTO before_cost FROM fad157_summary WHERE phase = 'without_indexes' AND operation = operation_name;
    SELECT * INTO after_cost FROM fad157_summary WHERE phase = 'with_indexes' AND operation = operation_name;
    -- Engineering regression budgets, not an invented original latency SLO:
    -- 500-row median <= 3x baseline + 50 ms scheduling allowance; write-ahead
    -- log <= 2.5x baseline + 64 KiB. Exact costs are printed for release review.
    IF before_cost.wal_bytes <= 0 OR after_cost.wal_bytes <= 0
      OR after_cost.median_ms > before_cost.median_ms * 3 + 50
      OR after_cost.wal_bytes > before_cost.wal_bytes * 2.5 + 65536 THEN
      RAISE EXCEPTION 'identity_index_write_budget_exceeded: % before=% after=%',
        operation_name, row_to_json(before_cost), row_to_json(after_cost);
    END IF;
  END LOOP;
END
$budget$;

-- Behavior and organization scope must remain unchanged with normalized,
-- conflicting, absent and empty inputs. No deduplication is hidden in an index.
DO $semantics$
DECLARE
  org_id text := current_setting('fad157.org');
  result jsonb;
BEGIN
  result := public.resolve_tenant_import_identity(org_id, ' SYNTHETIC-1@EXAMPLE.INVALID ', '90000000-0001');
  IF result->>'id' IS DISTINCT FROM org_id || '-person-1' OR result->>'matchedBy' <> 'email' THEN
    RAISE EXCEPTION 'normalized_combined_match_changed';
  END IF;
  result := public.resolve_tenant_import_identity(org_id, NULL, '90000000-0001');
  IF result->>'id' IS DISTINCT FROM org_id || '-person-1' OR result->>'matchedBy' <> 'personalNumber' THEN
    RAISE EXCEPTION 'normalized_number_only_match_changed';
  END IF;
  IF public.resolve_tenant_import_identity(org_id, ' ', '-') IS NOT NULL
    OR public.resolve_tenant_import_identity(org_id, 'absent@example.invalid', NULL) IS NOT NULL
    OR public.resolve_tenant_import_identity(org_id || '-writes', 'synthetic-1@example.invalid', NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'empty_absent_or_foreign_identity_matched';
  END IF;
  BEGIN
    PERFORM public.resolve_tenant_import_identity(org_id, 'synthetic-1@example.invalid', '900000000002');
    RAISE EXCEPTION 'conflicting_identifiers_accepted';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'tenant_identity_conflict' THEN RAISE; END IF;
  END;
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName", email)
  VALUES (org_id || '-duplicate', org_id, 'Synthetic', 'Duplicate', ' SYNTHETIC-1@EXAMPLE.INVALID ');
  BEGIN
    PERFORM public.resolve_tenant_import_identity(org_id, 'synthetic-1@example.invalid', NULL);
    RAISE EXCEPTION 'duplicate_normalized_identity_accepted';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'tenant_identity_conflict' THEN RAISE; END IF;
  END;
  DELETE FROM public."Person" WHERE id = org_id || '-duplicate';
  IF has_function_privilege('anon', 'public.resolve_tenant_import_identity(text,text,text)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.resolve_tenant_import_identity(text,text,text)', 'EXECUTE')
    OR NOT has_function_privilege('service_role', 'public.resolve_tenant_import_identity(text,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'identity_resolver_grants_changed';
  END IF;
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  BEGIN
    PERFORM public.resolve_tenant_import_identity(org_id, 'synthetic-1@example.invalid', NULL);
    RAISE EXCEPTION 'identity_resolver_skipped_role_guard';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'service_role_required' THEN RAISE; END IF;
  END;
END
$semantics$;

SELECT 'FAD157_identity_costs' AS evidence,
  jsonb_agg(to_jsonb(s) ORDER BY operation, phase) AS measurements FROM fad157_summary s;
SELECT 'FAD157_representative_plans' AS evidence, phase, operation, plan
FROM fad157_measurements WHERE sample = 5 AND operation IN ('read_both', 'insert_500', 'update_500')
ORDER BY operation, phase;
SELECT 'FAD157_index_storage' AS evidence, pg_relation_size('public."Person"') AS table_bytes,
  pg_relation_size('public."Person_organization_normalized_email_idx"') AS email_index_bytes,
  pg_relation_size('public."Person_organization_normalized_number_idx"') AS number_index_bytes;

ROLLBACK;
