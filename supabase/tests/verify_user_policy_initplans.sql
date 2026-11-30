-- FAD-157: compare the previous and new policy predicates under real roles.
-- Production denies direct profile UPDATE at the grant layer. A temporary,
-- column-scoped test grant separately exercises the dormant UPDATE policy;
-- it is revoked after each phase and the complete fixture rolls back.
\set ON_ERROR_STOP on
BEGIN;

CREATE TEMP TABLE fad157_user_plans (
  phase text NOT NULL,
  sample integer NOT NULL,
  plan jsonb NOT NULL
) ON COMMIT DROP;

DO $policies$
DECLARE
  prefix text := 'fad157-user-' || gen_random_uuid()::text;
  own_auth uuid := gen_random_uuid();
  other_auth uuid := gen_random_uuid();
  foreign_auth uuid := gen_random_uuid();
  inactive_auth uuid := gen_random_uuid();
  unlinked_auth uuid := gen_random_uuid();
  phase text;
  sample integer;
  count_rows integer;
  ids text[];
  query_plan jsonb;
  current_qual text;
  current_check text;
  initplans integer;
BEGIN
  IF has_table_privilege('authenticated', 'public."User"', 'UPDATE')
    OR has_column_privilege('authenticated', 'public."User"', 'lastLoginAt', 'UPDATE')
    OR has_table_privilege('anon', 'public."User"', 'SELECT') THEN
    RAISE EXCEPTION 'profile_grants_are_broader_than_the_existing_contract';
  END IF;
  SELECT qual INTO current_qual FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'User' AND policyname = 'user_read_own_profile';
  IF current_qual IS NULL OR current_qual !~ 'SELECT auth\.uid\(\)' THEN
    RAISE EXCEPTION 'installed_profile_read_policy_has_no_identity_subquery';
  END IF;
  SELECT qual, with_check INTO current_qual, current_check FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'User' AND policyname = 'user_update_own_profile';
  IF current_qual IS NULL OR current_qual !~ 'SELECT auth\.uid\(\)'
    OR current_check IS NULL OR current_check !~ 'SELECT auth\.uid\(\)' THEN
    RAISE EXCEPTION 'installed_profile_update_policy_has_no_identity_subquery';
  END IF;

  INSERT INTO public."Organization" (id, name, "legalName")
  VALUES (prefix, 'Synthetic own organization', 'Synthetic'),
    (prefix || '-foreign', 'Synthetic foreign organization', 'Synthetic');
  INSERT INTO auth.users (id, email, raw_user_meta_data)
  VALUES (own_auth, prefix || '-own@example.invalid', '{"claim_mode":"invitation"}'),
    (other_auth, prefix || '-other@example.invalid', '{"claim_mode":"invitation"}'),
    (foreign_auth, prefix || '-foreign@example.invalid', '{"claim_mode":"invitation"}'),
    (inactive_auth, prefix || '-inactive@example.invalid', '{"claim_mode":"invitation"}'),
    (unlinked_auth, prefix || '-unlinked@example.invalid', '{"claim_mode":"invitation"}');
  INSERT INTO public."User" (id, "authUserId", "organizationId", email, "isActive")
  VALUES (prefix || '-own', own_auth, prefix, prefix || '-own@example.invalid', true),
    (prefix || '-other', other_auth, prefix, prefix || '-other@example.invalid', true),
    (prefix || '-foreign', foreign_auth, prefix || '-foreign', prefix || '-foreign@example.invalid', true),
    (prefix || '-inactive', inactive_auth, prefix, prefix || '-inactive@example.invalid', false);
  ANALYZE public."User";

  FOREACH phase IN ARRAY ARRAY['direct_auth_uid', 'statement_initplan'] LOOP
    IF phase = 'direct_auth_uid' THEN
      ALTER POLICY "user_read_own_profile" ON public."User" USING ("authUserId" = auth.uid());
      ALTER POLICY "user_update_own_profile" ON public."User"
        USING ("authUserId" = auth.uid()) WITH CHECK ("authUserId" = auth.uid() AND "isActive" = true);
    ELSE
      ALTER POLICY "user_read_own_profile" ON public."User" USING ("authUserId" = (SELECT auth.uid()));
      ALTER POLICY "user_update_own_profile" ON public."User"
        USING ("authUserId" = (SELECT auth.uid()))
        WITH CHECK ("authUserId" = (SELECT auth.uid()) AND "isActive" = true);
    END IF;

    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', own_auth::text, true);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', own_auth)::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    SELECT array_agg(id ORDER BY id) INTO ids FROM public."User";
    IF ids IS DISTINCT FROM ARRAY[prefix || '-own'] THEN
      RAISE EXCEPTION 'profile_read_crossed_same_or_foreign_organization: %', phase;
    END IF;
    BEGIN
      UPDATE public."User" SET "lastLoginAt" = CURRENT_TIMESTAMP WHERE id = prefix || '-own';
      RAISE EXCEPTION 'direct_profile_write_was_granted: %', phase;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
      PERFORM public.resolve_tenant_import_identity(prefix, 'synthetic@example.invalid', NULL);
      RAISE EXCEPTION 'authenticated_executed_identity_resolver';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    EXECUTE 'RESET ROLE';

    FOR sample IN 1..5 LOOP
      EXECUTE 'SET LOCAL ROLE authenticated';
      EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT id, email FROM public."User"' INTO query_plan;
      EXECUTE 'RESET ROLE';
      INSERT INTO fad157_user_plans VALUES (phase, sample, query_plan);
      IF (query_plan->0->'Plan'->>'Actual Rows')::integer IS DISTINCT FROM 1 THEN
        RAISE EXCEPTION 'profile_plan_returned_another_profile';
      END IF;
      IF phase = 'statement_initplan' THEN
        WITH RECURSIVE nodes(node) AS (
          SELECT query_plan->0->'Plan'
          UNION ALL
          SELECT child FROM nodes CROSS JOIN LATERAL
            jsonb_array_elements(COALESCE(node->'Plans', '[]'::jsonb)) child
        )
        SELECT count(*) INTO initplans FROM nodes
          WHERE node->>'Parent Relationship' = 'InitPlan' AND (node->>'Actual Loops')::integer = 1;
        IF initplans <> 1 THEN
          RAISE EXCEPTION 'profile_identity_is_not_a_single_executed_read_initplan';
        END IF;
      END IF;
    END LOOP;

    -- Missing JWT subject sees no profile. Changing the subject on the same
    -- connection immediately changes the visible identity; no session cache.
    PERFORM set_config('request.jwt.claim.sub', '', true);
    PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    SELECT count(*) INTO count_rows FROM public."User";
    IF count_rows <> 0 THEN RAISE EXCEPTION 'missing_subject_read_a_profile'; END IF;
    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.sub', foreign_auth::text, true);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', foreign_auth)::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    SELECT array_agg(id) INTO ids FROM public."User";
    IF ids IS DISTINCT FROM ARRAY[prefix || '-foreign'] THEN RAISE EXCEPTION 'identity_change_was_cached'; END IF;
    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.sub', inactive_auth::text, true);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', inactive_auth)::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    SELECT array_agg(id) INTO ids FROM public."User";
    -- Preserve the original profile-read predicate. Deactivation enforcement
    -- belongs to the existing context/command checks, not a new policy change.
    IF ids IS DISTINCT FROM ARRAY[prefix || '-inactive'] THEN RAISE EXCEPTION 'inactive_profile_read_semantics_changed'; END IF;
    EXECUTE 'RESET ROLE';

    -- Isolate UPDATE-policy equivalence without changing production grants.
    GRANT UPDATE ("lastLoginAt", "authUserId", "isActive") ON public."User" TO authenticated;
    PERFORM set_config('request.jwt.claim.sub', own_auth::text, true);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', own_auth)::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    UPDATE public."User" SET "lastLoginAt" = CURRENT_TIMESTAMP WHERE id = prefix || '-own';
    GET DIAGNOSTICS count_rows = ROW_COUNT;
    IF count_rows <> 1 THEN RAISE EXCEPTION 'own_profile_update_policy_changed'; END IF;
    UPDATE public."User" SET "lastLoginAt" = CURRENT_TIMESTAMP WHERE id IN (prefix || '-other', prefix || '-foreign');
    GET DIAGNOSTICS count_rows = ROW_COUNT;
    IF count_rows <> 0 THEN RAISE EXCEPTION 'profile_update_crossed_identity_boundary'; END IF;
    BEGIN
      UPDATE public."User" SET "authUserId" = unlinked_auth WHERE id = prefix || '-own';
      RAISE EXCEPTION 'profile_identity_rebinding_was_allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
      UPDATE public."User" SET "isActive" = false WHERE id = prefix || '-own';
      RAISE EXCEPTION 'profile_active_with_check_was_removed';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    EXECUTE 'RESET ROLE';
    REVOKE UPDATE ("lastLoginAt", "authUserId", "isActive") ON public."User" FROM authenticated;
    IF EXISTS (SELECT 1 FROM public."User" WHERE id IN (prefix || '-other', prefix || '-foreign') AND "lastLoginAt" IS NOT NULL)
      OR NOT EXISTS (SELECT 1 FROM public."User" WHERE id = prefix || '-own' AND "authUserId" = own_auth AND "isActive") THEN
      RAISE EXCEPTION 'negative_profile_write_changed_data';
    END IF;
  END LOOP;
  IF has_column_privilege('authenticated', 'public."User"', 'lastLoginAt', 'UPDATE') THEN
    RAISE EXCEPTION 'temporary_profile_test_grant_not_removed';
  END IF;
  EXECUTE 'SET LOCAL ROLE anon';
  BEGIN
    PERFORM 1 FROM public."User";
    RAISE EXCEPTION 'anonymous_read_profile';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  EXECUTE 'RESET ROLE';
END
$policies$;

-- The unique authUserId index already bounds own-profile reads. These measured
-- values document the actual effect; no fictitious large speedup is required.
SELECT 'FAD157_user_policy_costs' AS evidence, phase, count(*) AS samples,
  percentile_cont(0.95) WITHIN GROUP (ORDER BY (plan->0->>'Execution Time')::numeric) AS p95_ms,
  avg(COALESCE((plan->0->'Plan'->>'Shared Hit Blocks')::integer, 0)
    + COALESCE((plan->0->'Plan'->>'Shared Read Blocks')::integer, 0)) AS shared_blocks
FROM fad157_user_plans GROUP BY phase ORDER BY phase;
SELECT 'FAD157_user_policy_plans' AS evidence, phase, plan
FROM fad157_user_plans WHERE sample = 5 ORDER BY phase;

ROLLBACK;
