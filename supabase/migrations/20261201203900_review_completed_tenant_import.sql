BEGIN;

ALTER TABLE public."ImportJob" ADD COLUMN "mappedSourceHash" text
  CHECK ("mappedSourceHash" IS NULL OR "mappedSourceHash" ~ '^[a-f0-9]{64}$');

CREATE FUNCTION public.apply_tenant_import_row(p_org text, p_actor text, v_row jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_result jsonb;
  v_domain jsonb;
  v_error text;
BEGIN
  BEGIN
    v_result := public.tenant_import_row_preview(p_org, v_row);
    IF v_result->>'status' = 'created' THEN
      v_domain := public.register_existing_tenant(
        p_org, v_result->>'unitId', v_row->>'firstName', v_row->>'lastName',
        NULLIF(v_row->>'email',''), NULLIF(v_row->>'phone',''), NULLIF(v_row->>'personalNumber',''),
        NULL, NULL, NULL, NULLIF(v_row->>'contractNumber',''), (v_result->>'contractStartDate')::timestamp,
        NULL, (v_result->>'rent')::numeric, NULL, 3, NULL,
        NULLIF(v_row->>'externalSystem',''), NULLIF(v_row->>'externalCustomerId',''), NULL, p_actor);
      v_result := jsonb_build_object('status', 'created', 'message', 'Avtal skapat.',
        'contractId', v_domain->'contract'->>'id', 'personId', v_domain->'person'->>'id');
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_error := CASE SQLERRM
      WHEN 'unit_not_found' THEN 'Objektet finns inte.'
      WHEN 'unit_has_binding_contract' THEN 'Objektet har redan ett aktivt eller bindande avtal.'
      WHEN 'contract_number_exists' THEN 'Avtalsnumret finns redan.'
      WHEN 'tenant_identity_conflict' THEN 'E-postadressen och personnumret stämmer inte överens.'
      WHEN 'external_customer_reference_conflict' THEN 'Externt kund-ID är redan kopplat till en annan person.'
      WHEN 'external_contract_reference_conflict' THEN 'Externt avtals-ID är redan kopplat till ett annat avtal.'
      ELSE NULL END;
    IF v_error IS NULL THEN RAISE; END IF;
    v_result := jsonb_build_object('status', CASE WHEN SQLERRM = 'unit_has_binding_contract' THEN 'skipped' ELSE 'error' END, 'message', v_error);
  END;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.apply_tenant_import_row(text,text,jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.tenant_import_job_command(
  p_organization_id text, p_actor_user_id text, p_command text,
  p_job_id text, p_rows jsonb, p_expected_offset integer, p_mapped_source_hash text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp AS $$
DECLARE
  v_job public."ImportJob"%ROWTYPE;
  v_hash text;
  v_job_id text;
  v_entry jsonb;
  v_row jsonb;
  v_result jsonb;
  v_results jsonb;
  v_offset integer;
  v_stop integer;
  v_index integer;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' OR NOT EXISTS (
    SELECT 1 FROM public."User" u JOIN public."UserRole" ur ON ur."userId" = u.id AND ur."propertyId" IS NULL
    JOIN public."Role" r ON r.id = ur."roleId" AND (r."organizationId" IS NULL OR r."organizationId" = p_organization_id)
    JOIN public."RolePermission" rp ON rp."roleId" = r.id
    WHERE u.id = p_actor_user_id AND u."organizationId" = p_organization_id AND u."isActive"
      AND u."staffDeactivatedAt" IS NULL AND u."supplierId" IS NULL AND rp.permission IN ('*','imports:*','imports:create')
  ) THEN RAISE EXCEPTION 'import_permission_denied' USING ERRCODE = '42501'; END IF;
  IF p_command IS NULL OR p_command NOT IN ('prepare','batch','read','cancel') THEN
    RAISE EXCEPTION 'invalid_import_command' USING ERRCODE = '22023';
  END IF;
  IF p_mapped_source_hash IS NOT NULL AND (p_command <> 'prepare' OR p_mapped_source_hash !~ '^[a-f0-9]{64}$') THEN
    RAISE EXCEPTION 'invalid_import_command' USING ERRCODE = '22023';
  END IF;
  IF p_command = 'prepare' THEN
    -- Preview validation is part of creating the durable source. No business
    -- rows, accounts, invitations or outgoing messages are created here.
    PERFORM public.preview_tenant_import_rows(p_organization_id, p_actor_user_id, p_rows);
    v_hash := encode(extensions.digest(p_rows::text, 'sha256'), 'hex');
    v_job_id := gen_random_uuid()::text;
    INSERT INTO public."ImportJob" (id, "organizationId", "importType", "fileName", status, "totalRows", "rowResults",
      "createdByUserId", "startedAt", "sourceHash", "sourceRows", "sourceExpiresAt", "mappedSourceHash")
    VALUES (v_job_id, p_organization_id, 'tenants', 'import.csv', 'RUNNING', jsonb_array_length(p_rows), '[]',
      p_actor_user_id, clock_timestamp(), v_hash,
      (SELECT jsonb_agg(jsonb_build_object('row', ordinality, 'id', v_job_id || ':' || ordinality,
        'hash', encode(extensions.digest(value::text, 'sha256'), 'hex'), 'payload', value) ORDER BY ordinality)
        FROM jsonb_array_elements(p_rows) WITH ORDINALITY), clock_timestamp() + interval '7 days', p_mapped_source_hash)
    ON CONFLICT ("organizationId", "importType", "sourceHash")
      WHERE "sourceHash" IS NOT NULL AND status IN ('RUNNING','COMPLETED','COMPLETED_WITH_ERRORS') DO NOTHING;
    SELECT id INTO v_job_id FROM public."ImportJob" WHERE "organizationId" = p_organization_id
      AND "importType" = 'tenants' AND "sourceHash" = v_hash AND status IN ('RUNNING','COMPLETED','COMPLETED_WITH_ERRORS');
  ELSE v_job_id := p_job_id;
  END IF;
  SELECT * INTO v_job FROM public."ImportJob" WHERE id = v_job_id AND "organizationId" = p_organization_id AND "importType" = 'tenants' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'import_job_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_job."sourceHash" IS NULL THEN RAISE EXCEPTION 'import_job_not_resumable' USING ERRCODE = '22023'; END IF;
  IF p_command = 'prepare' AND v_job."sourceHash" IS DISTINCT FROM v_hash THEN
    RAISE EXCEPTION 'import_source_changed' USING ERRCODE = 'PT409';
  END IF;
  v_results := COALESCE(v_job."rowResults", '[]');
  v_offset := jsonb_array_length(v_results);
  IF v_job."sourceRows" IS NOT NULL AND (v_job."sourceExpiresAt" <= clock_timestamp() OR p_command = 'cancel') THEN
    UPDATE public."ImportJob" SET status = 'FAILED', "sourceRows" = NULL, "sourceExpiresAt" = NULL, "finishedAt" = clock_timestamp()
      WHERE id = v_job.id RETURNING * INTO v_job;
    PERFORM public.write_audit_event(p_organization_id, 'tenant_import_cancelled', 'import_job', v_job.id,
      NULL, jsonb_build_object('processedRows', v_offset, 'reason', CASE WHEN p_command = 'cancel' THEN 'operator' ELSE 'source_expired' END), 'user', p_actor_user_id, NULL);
  END IF;
  IF p_command = 'batch' AND v_job.status = 'RUNNING' THEN
    IF p_expected_offset IS NULL OR p_expected_offset < 0 OR p_expected_offset > v_offset THEN
      RAISE EXCEPTION 'import_offset_changed' USING ERRCODE = 'PT409';
    END IF;
    -- A repeated already-committed batch returns the saved receipts unchanged.
    IF p_expected_offset = v_offset THEN
      IF v_job."sourceRows" IS NULL THEN RAISE EXCEPTION 'import_source_unavailable' USING ERRCODE = '22023'; END IF;
      PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tenant-import:' || p_organization_id, 0));
      v_stop := LEAST(v_offset + 50, v_job."totalRows");
      FOR v_index IN v_offset..v_stop - 1 LOOP
        v_entry := v_job."sourceRows"->v_index;
        v_row := v_entry->'payload';
        IF v_entry->>'hash' IS DISTINCT FROM encode(extensions.digest(v_row::text, 'sha256'), 'hex') THEN
          RAISE EXCEPTION 'import_source_changed' USING ERRCODE = 'PT409';
        END IF;
        v_result := public.apply_tenant_import_row(p_organization_id, p_actor_user_id, v_row);
        v_result := (v_result - 'unitId' - 'rent' - 'contractStartDate') || jsonb_build_object(
          'row', v_index + 1, 'rowId', v_entry->>'id', 'sourceHash', v_entry->>'hash');
        v_results := v_results || jsonb_build_array(v_result);
      END LOOP;
      UPDATE public."ImportJob" SET "rowResults" = v_results,
        "successRows" = (SELECT count(*) FROM jsonb_array_elements(v_results) r WHERE r->>'status' = 'created'),
        "errorRows" = (SELECT count(*) FROM jsonb_array_elements(v_results) r WHERE r->>'status' = 'error'),
        "skippedRows" = (SELECT count(*) FROM jsonb_array_elements(v_results) r WHERE r->>'status' = 'skipped'),
        status = CASE WHEN v_stop < "totalRows" THEN 'RUNNING'::public."ImportJobStatus"
          WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(v_results) r WHERE r->>'status' = 'error') THEN 'COMPLETED_WITH_ERRORS'::public."ImportJobStatus"
          ELSE 'COMPLETED'::public."ImportJobStatus" END,
        "finishedAt" = CASE WHEN v_stop = "totalRows" THEN clock_timestamp() ELSE NULL END,
        "sourceRows" = CASE WHEN v_stop = "totalRows" THEN NULL ELSE "sourceRows" END,
        "sourceExpiresAt" = CASE WHEN v_stop = "totalRows" THEN NULL ELSE "sourceExpiresAt" END
      WHERE id = v_job.id RETURNING * INTO v_job;
      v_offset := jsonb_array_length(v_results);
      IF v_job.status IN ('COMPLETED', 'COMPLETED_WITH_ERRORS') THEN
        PERFORM public.write_audit_event(p_organization_id, 'tenant_import', 'import_job', v_job.id,
          NULL, jsonb_build_object('total', v_job."totalRows", 'success', v_job."successRows", 'errors', v_job."errorRows", 'skipped', v_job."skippedRows"), 'user', p_actor_user_id, NULL);
      END IF;
    END IF;
  END IF;
  RETURN (to_jsonb(v_job) - 'sourceRows' - 'sourceExpiresAt') || jsonb_build_object('processedRows', v_offset, 'complete', v_job.status <> 'RUNNING');
END;
$$;

REVOKE ALL ON FUNCTION public.tenant_import_job_command(text,text,text,text,jsonb,integer,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_import_job_command(text,text,text,text,jsonb,integer,text) TO service_role;

-- Preserve the original database entry point for earlier app revisions.
CREATE OR REPLACE FUNCTION public.tenant_import_job_command(
  p_organization_id text, p_actor_user_id text, p_command text,
  p_job_id text DEFAULT NULL, p_rows jsonb DEFAULT NULL, p_expected_offset integer DEFAULT 0
)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.tenant_import_job_command(p_organization_id, p_actor_user_id, p_command,
    p_job_id, p_rows, p_expected_offset, NULL);
$$;

CREATE FUNCTION public.review_tenant_import_source(
  p_organization_id text, p_actor_user_id text, p_job_id text,
  p_rows jsonb, p_mapped_source_hash text, p_row_number integer, p_attempt uuid
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp AS $$
DECLARE
  v_job jsonb;
  v_saved jsonb;
  v_claim record;
  v_result jsonb;
  v_results jsonb;
  v_row jsonb;
  v_index integer := p_row_number - 1;
BEGIN
  -- The canonical read authorizes the actor and locks the job.
  v_job := public.tenant_import_job_command(p_organization_id, p_actor_user_id, 'read', p_job_id);
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array'
    OR encode(extensions.digest(p_rows::text, 'sha256'), 'hex') IS DISTINCT FROM v_job->>'sourceHash'
    OR (v_job->>'mappedSourceHash' IS NOT NULL AND p_mapped_source_hash IS DISTINCT FROM v_job->>'mappedSourceHash') THEN
    RAISE EXCEPTION 'import_source_changed' USING ERRCODE = 'PT409';
  END IF;
  IF p_row_number IS NULL THEN RETURN v_job; END IF;
  IF p_attempt IS NULL OR v_job->>'status' NOT IN ('COMPLETED','COMPLETED_WITH_ERRORS')
    OR p_row_number NOT BETWEEN 1 AND (v_job->>'processedRows')::integer THEN
    RAISE EXCEPTION 'import_row_not_reconsiderable' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_claim FROM public.claim_idempotent_operation(
    p_organization_id, 'user', p_actor_user_id, 'tenant_import_reconsider_row', p_attempt::text,
    encode(extensions.digest(jsonb_build_array(p_job_id, p_row_number)::text, 'sha256'), 'hex'), 120
  );
  IF v_claim."isReplay" THEN RETURN v_job; END IF;
  v_results := v_job->'rowResults';
  v_saved := v_results->v_index;
  IF v_saved->>'reconsideredAt' IS NOT NULL AND v_saved->>'status' = 'created' THEN
    PERFORM public.complete_idempotent_operation(v_claim."recordId", 200, jsonb_build_object('row', p_row_number));
    RETURN v_job;
  END IF;
  IF v_saved->>'status' IS DISTINCT FROM 'skipped' THEN
    RAISE EXCEPTION 'import_row_not_reconsiderable' USING ERRCODE = '22023';
  END IF;
  v_row := p_rows->v_index;
  IF v_saved->>'sourceHash' IS DISTINCT FROM encode(extensions.digest(v_row::text, 'sha256'), 'hex') THEN
    RAISE EXCEPTION 'import_source_changed' USING ERRCODE = 'PT409';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tenant-import:' || p_organization_id, 0));
  v_result := public.apply_tenant_import_row(p_organization_id, p_actor_user_id, v_row);
  v_result := (v_result - 'unitId' - 'rent' - 'contractStartDate') || jsonb_build_object(
    'row', p_row_number, 'rowId', v_saved->>'rowId', 'sourceHash', v_saved->>'sourceHash', 'reconsideredAt', clock_timestamp());
  v_results := jsonb_set(v_results, ARRAY[v_index::text], v_result, false);
  UPDATE public."ImportJob" SET "rowResults" = v_results,
    "successRows" = (SELECT count(*) FROM jsonb_array_elements(v_results) r WHERE r->>'status' = 'created'),
    "errorRows" = (SELECT count(*) FROM jsonb_array_elements(v_results) r WHERE r->>'status' = 'error'),
    "skippedRows" = (SELECT count(*) FROM jsonb_array_elements(v_results) r WHERE r->>'status' = 'skipped'),
    status = CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(v_results) r WHERE r->>'status' = 'error')
      THEN 'COMPLETED_WITH_ERRORS'::public."ImportJobStatus" ELSE 'COMPLETED'::public."ImportJobStatus" END
  WHERE id = p_job_id AND "organizationId" = p_organization_id;
  PERFORM public.write_audit_event(p_organization_id, 'tenant_import_row_reconsidered', 'import_job', p_job_id,
    jsonb_build_object('row', p_row_number, 'status', 'skipped'),
    jsonb_build_object('row', p_row_number, 'status', v_result->>'status'), 'user', p_actor_user_id, NULL);
  PERFORM public.complete_idempotent_operation(v_claim."recordId", 200, jsonb_build_object('row', p_row_number));
  RETURN public.tenant_import_job_command(p_organization_id, p_actor_user_id, 'read', p_job_id);
END;
$$;
REVOKE ALL ON FUNCTION public.review_tenant_import_source(text,text,text,jsonb,text,integer,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_tenant_import_source(text,text,text,jsonb,text,integer,uuid) TO service_role;

COMMIT;
