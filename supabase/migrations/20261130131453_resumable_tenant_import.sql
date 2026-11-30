BEGIN;

-- All import entry points take the organization import lock before unit locks.
-- This keeps multi-row batches and existing single-row registration in one
-- lock order while preserving the canonical command and its authorization.
CREATE OR REPLACE FUNCTION public.register_existing_tenant(
  p_organization_id text,
  p_unit_id text,
  p_first_name text,
  p_last_name text,
  p_email text,
  p_phone text,
  p_personal_number text,
  p_address text,
  p_postal_code text,
  p_city text,
  p_contract_number text,
  p_contract_start_date timestamp without time zone,
  p_contract_end_date timestamp without time zone,
  p_rent numeric,
  p_deposit numeric,
  p_notice_period_months integer,
  p_invoice_reference text,
  p_external_system text,
  p_external_customer_id text,
  p_external_contract_id text,
  p_actor_user_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $function$
DECLARE
  v_unit public."Unit"%ROWTYPE;
  v_person public."Person"%ROWTYPE;
  v_person_id text;
  v_match jsonb;
  v_person_created boolean := false;
  v_contract_id text := gen_random_uuid()::text;
  v_contract_number text := NULLIF(trim(p_contract_number), '');
  v_counter integer;
  v_email text := NULLIF(lower(trim(p_email)), '');
  v_personal_number text := NULLIF(regexp_replace(COALESCE(p_personal_number, ''), '[^0-9]', '', 'g'), '');
  v_contract_type public."ContractType";
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'service_role_required'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tenant-import:' || p_organization_id, 0));
  SELECT * INTO v_unit
  FROM public."Unit"
  WHERE "id" = p_unit_id AND "organizationId" = p_organization_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unit_not_found'; END IF;
  IF p_contract_start_date IS NULL OR p_contract_end_date < p_contract_start_date THEN
    RAISE EXCEPTION 'invalid_contract_period' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public."Contract" c
    WHERE c."unitId" = p_unit_id
      AND c."status" IN ('ACTIVE','SIGNED','SENT_FOR_SIGNING','PARTIALLY_SIGNED')
      AND (c."endDate" IS NULL OR c."endDate"::date >= p_contract_start_date::date)
      AND (p_contract_end_date IS NULL OR c."startDate"::date <= p_contract_end_date::date)
  ) THEN RAISE EXCEPTION 'unit_has_binding_contract'; END IF;

  PERFORM 1 FROM public."Person"
  WHERE "organizationId" = p_organization_id AND (
    lower(trim("email")) = v_email
    OR NULLIF(regexp_replace(COALESCE("personalNumber", ''), '[^0-9]', '', 'g'), '') = v_personal_number
  )
  ORDER BY "id"
  FOR UPDATE;

  v_match := public.resolve_tenant_import_identity(p_organization_id, v_email, v_personal_number);
  IF v_match IS NOT NULL THEN
    SELECT * INTO v_person
    FROM public."Person"
    WHERE "organizationId" = p_organization_id AND "id" = v_match->>'id'
    FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'tenant_identity_changed'; END IF;
  END IF;

  IF v_person."id" IS NULL THEN
    v_person_id := gen_random_uuid()::text;
    INSERT INTO public."Person" (
      "id", "organizationId", "firstName", "lastName", "email", "phone",
      "personalNumber", "address", "postalCode", "city"
    ) VALUES (
      v_person_id, p_organization_id, trim(p_first_name), trim(p_last_name),
      v_email, NULLIF(trim(p_phone), ''), v_personal_number,
      NULLIF(trim(p_address), ''), NULLIF(trim(p_postal_code), ''),
      NULLIF(trim(p_city), '')
    )
    RETURNING * INTO v_person;
    v_person_created := true;
  ELSE
    v_person_id := v_person."id";
    UPDATE public."Person"
    SET "phone" = COALESCE("phone", NULLIF(trim(p_phone), '')),
        "address" = COALESCE("address", NULLIF(trim(p_address), '')),
        "postalCode" = COALESCE("postalCode", NULLIF(trim(p_postal_code), '')),
        "city" = COALESCE("city", NULLIF(trim(p_city), '')),
        "personalNumber" = COALESCE("personalNumber", v_personal_number)
    WHERE "id" = v_person_id
    RETURNING * INTO v_person;
  END IF;

  INSERT INTO public."PersonRole" ("personId", "role")
  VALUES (v_person_id, 'TENANT')
  ON CONFLICT ("personId", "role") DO NOTHING;

  IF v_contract_number IS NULL THEN
    INSERT INTO public."Counter" ("organizationId", "key", "value")
    VALUES (p_organization_id, 'contract', 1)
    ON CONFLICT ("organizationId", "key")
    DO UPDATE SET "value" = public."Counter"."value" + 1
    RETURNING "value" INTO v_counter;
    v_contract_number := 'HK-' || extract(year FROM CURRENT_DATE)::integer || '-' || v_counter;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public."Contract"
    WHERE "organizationId" = p_organization_id AND "contractNumber" = v_contract_number
  ) THEN RAISE EXCEPTION 'contract_number_exists'; END IF;

  v_contract_type := public.contract_type_for_unit(v_unit."type");
  INSERT INTO public."Contract" (
    "id", "organizationId", "unitId", "contractNumber", "type", "status",
    "startDate", "endDate", "noticePeriodMonths", "rent", "deposit",
    "invoiceReference", "isImported", "activatedAt"
  ) VALUES (
    v_contract_id, p_organization_id, p_unit_id, v_contract_number,
    v_contract_type, 'ACTIVE', p_contract_start_date, p_contract_end_date,
    COALESCE(p_notice_period_months, 3), p_rent, p_deposit,
    p_invoice_reference, true, p_contract_start_date
  );
  INSERT INTO public."ContractParty" (
    "contractId", "personId", "role", "signedAt", "signatureMethod"
  ) VALUES (
    v_contract_id, v_person_id, 'TENANT', p_contract_start_date, 'manual'
  );
  INSERT INTO public."ContractVersion" (
    "contractId", "versionNumber", "content", "createdByUserId"
  ) VALUES (
    v_contract_id, 1,
    jsonb_build_object(
      'rent', p_rent,
      'startDate', p_contract_start_date,
      'imported', true
    ),
    p_actor_user_id
  );
  INSERT INTO public."ContractStatusEvent" (
    "contractId", "toStatus", "comment", "changedByUserId"
  ) VALUES (
    v_contract_id, 'ACTIVE', 'Importerat befintligt avtal', p_actor_user_id
  );
  IF public.rental_period_is_current(p_contract_start_date, p_contract_end_date, NULL) THEN
    UPDATE public."Unit" SET "status" = 'RENTED' WHERE "id" = p_unit_id
      AND "status" NOT IN ('SOLD','RENOVATING','BLOCKED','NOT_RENTABLE','ARCHIVED');
  END IF;

  IF p_external_system IS NOT NULL AND p_external_customer_id IS NOT NULL THEN
    INSERT INTO public."ExternalReference" (
      "organizationId", "externalSystem", "entityType", "externalId", "personId"
    ) VALUES (
      p_organization_id, p_external_system, 'customer', p_external_customer_id, v_person_id
    )
    ON CONFLICT ("organizationId", "externalSystem", "entityType", "externalId")
    DO UPDATE SET "personId" = EXCLUDED."personId", "updatedAt" = CURRENT_TIMESTAMP
    WHERE "ExternalReference"."personId" IS NULL OR "ExternalReference"."personId" = EXCLUDED."personId";
    IF NOT FOUND THEN RAISE EXCEPTION 'external_customer_reference_conflict' USING ERRCODE = '23514'; END IF;
  END IF;
  IF p_external_system IS NOT NULL AND p_external_contract_id IS NOT NULL THEN
    INSERT INTO public."ExternalReference" (
      "organizationId", "externalSystem", "entityType", "externalId", "contractId"
    ) VALUES (
      p_organization_id, p_external_system, 'contract', p_external_contract_id, v_contract_id
    )
    ON CONFLICT ("organizationId", "externalSystem", "entityType", "externalId")
    DO UPDATE SET "contractId" = EXCLUDED."contractId", "updatedAt" = CURRENT_TIMESTAMP
    WHERE "ExternalReference"."contractId" IS NULL OR "ExternalReference"."contractId" = EXCLUDED."contractId";
    IF NOT FOUND THEN RAISE EXCEPTION 'external_contract_reference_conflict' USING ERRCODE = '23514'; END IF;
  END IF;

  INSERT INTO public."AuditEvent" (
    "organizationId", "userId", "actorType", "actorId", "action",
    "entityType", "entityId", "after"
  ) VALUES (
    p_organization_id, p_actor_user_id, 'user', p_actor_user_id,
    'register_existing_tenant', 'contract', v_contract_id,
    jsonb_build_object(
      'personId', v_person_id,
      'personCreated', v_person_created,
      'unitId', p_unit_id,
      'contractNumber', v_contract_number
    )
  );
  RETURN jsonb_build_object(
    'person', jsonb_build_object(
      'id', v_person_id,
      'firstName', v_person."firstName",
      'lastName', v_person."lastName",
      'email', v_person."email"
    ),
    'contract', jsonb_build_object(
      'id', v_contract_id,
      'contractNumber', v_contract_number,
      'status', 'ACTIVE'
    ),
    'personCreated', v_person_created
  );
END
$function$;

ALTER TABLE public."ImportJob"
  ADD COLUMN "sourceHash" text,
  ADD COLUMN "sourceRows" jsonb,
  ADD COLUMN "sourceExpiresAt" timestamptz,
  ADD CONSTRAINT "ImportJob_sourceHash_format" CHECK ("sourceHash" IS NULL OR "sourceHash" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "ImportJob_sourceRows_array" CHECK ("sourceRows" IS NULL OR jsonb_typeof("sourceRows") = 'array');
CREATE UNIQUE INDEX "ImportJob_tenant_source_unique" ON public."ImportJob" ("organizationId", "importType", "sourceHash")
  WHERE "sourceHash" IS NOT NULL AND status IN ('RUNNING','COMPLETED','COMPLETED_WITH_ERRORS');
CREATE INDEX "ImportJob_expiring_sources" ON public."ImportJob" ("sourceExpiresAt", id)
  WHERE "sourceRows" IS NOT NULL;

-- Inputs are normalized by the server CSV parser; this helper validates again
-- at the database boundary and uses the same canonical identity resolver.
CREATE FUNCTION public.tenant_import_row_preview(p_organization_id text, p_row jsonb, p_unit_state jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp AS $$
DECLARE
  v_unit_id text;
  v_unit_count integer;
  v_start date;
  v_rent numeric;
  v_match jsonb;
  v_message text;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'service_role_required' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(p_row) <> 'object' THEN RETURN jsonb_build_object('status', 'error', 'message', 'Ogiltig importrad.'); END IF;
  IF NULLIF(p_row->>'inputError', '') IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'error', 'message', left(p_row->>'inputError', 200));
  END IF;
  IF NULLIF(btrim(p_row->>'firstName'), '') IS NULL OR NULLIF(btrim(p_row->>'lastName'), '') IS NULL
    OR length(p_row->>'firstName') > 150 OR length(p_row->>'lastName') > 150 THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'Namn saknas eller är för långt.');
  END IF;
  IF jsonb_typeof(p_row->'rent') IS DISTINCT FROM 'number' THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'Ogiltig hyra.');
  END IF;
  v_rent := (p_row->>'rent')::numeric;
  IF v_rent <= 0 OR v_rent > 9999999999.99 OR round(v_rent, 2) <> v_rent THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'Ogiltig hyra.');
  END IF;
  BEGIN
    IF COALESCE(p_row->>'contractStartDate', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE invalid_datetime_format; END IF;
    v_start := (p_row->>'contractStartDate')::date;
  EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'Ogiltigt startdatum.');
  END;
  IF p_unit_state IS NULL THEN
    SELECT count(*), min(id) INTO v_unit_count, v_unit_id FROM public."Unit"
      WHERE "organizationId" = p_organization_id AND "unitNumber" = p_row->>'unitNumber';
  ELSE
    v_unit_count := COALESCE((p_unit_state->>'count')::integer, 0);
    v_unit_id := p_unit_state->>'id';
  END IF;
  IF v_unit_count = 0 THEN RETURN jsonb_build_object('status', 'error', 'message', 'Objektet finns inte.'); END IF;
  IF v_unit_count <> 1 THEN RETURN jsonb_build_object('status', 'error', 'message', 'Objektsnumret är inte unikt. Ange ett entydigt objektsnummer.'); END IF;
  IF EXISTS (SELECT 1 FROM public."Contract" WHERE "organizationId" = p_organization_id AND "unitId" = v_unit_id
    AND status IN ('ACTIVE','SIGNED','SENT_FOR_SIGNING','PARTIALLY_SIGNED')
    AND ("endDate" IS NULL OR "endDate"::date >= v_start)) THEN
    RETURN jsonb_build_object('status', 'skipped', 'message', 'Objektet har redan ett aktivt eller bindande avtal.');
  END IF;
  BEGIN
    v_match := public.resolve_tenant_import_identity(p_organization_id, p_row->>'email', p_row->>'personalNumber');
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'tenant_identity_conflict' THEN RAISE; END IF;
    RETURN jsonb_build_object('status', 'error', 'message', 'E-postadressen och personnumret stämmer inte överens. Kontrollera personuppgifterna innan import.');
  END;
  v_message := CASE WHEN v_match IS NULL THEN 'OK – ny person skapas.' ELSE 'OK – befintlig person matchad.' END;
  RETURN jsonb_build_object('status', 'created', 'message', v_message, 'unitId', v_unit_id, 'rent', v_rent, 'contractStartDate', v_start);
END;
$$;
REVOKE ALL ON FUNCTION public.tenant_import_row_preview(text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_import_row_preview(text,jsonb,jsonb) TO service_role;

CREATE FUNCTION public.preview_tenant_import_rows(p_organization_id text, p_actor_user_id text, p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp AS $$
DECLARE
  v_units jsonb;
  v_row record;
  v_results jsonb := '[]';
  v_result jsonb;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' OR NOT EXISTS (
    SELECT 1 FROM public."User" u JOIN public."UserRole" ur ON ur."userId" = u.id AND ur."propertyId" IS NULL
    JOIN public."Role" r ON r.id = ur."roleId" AND (r."organizationId" IS NULL OR r."organizationId" = p_organization_id)
    JOIN public."RolePermission" rp ON rp."roleId" = r.id
    WHERE u.id = p_actor_user_id AND u."organizationId" = p_organization_id AND u."isActive"
      AND u."staffDeactivatedAt" IS NULL AND u."supplierId" IS NULL AND rp.permission IN ('*','imports:*','imports:create')
  ) THEN RAISE EXCEPTION 'import_permission_denied' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 2000
    OR octet_length(p_rows::text) > 2000000 THEN RAISE EXCEPTION 'invalid_import_source' USING ERRCODE = '22023'; END IF;
  -- All unit identities are loaded once for this preview, including duplicates.
  SELECT COALESCE(jsonb_object_agg(s."unitNumber", jsonb_build_object('count', s.n, 'id', s.id)), '{}') INTO v_units
    FROM (SELECT u."unitNumber", count(*) n, min(u.id) id FROM public."Unit" u
      WHERE u."organizationId" = p_organization_id AND u."unitNumber" IN (SELECT value->>'unitNumber' FROM jsonb_array_elements(p_rows))
      GROUP BY u."unitNumber") s;
  FOR v_row IN SELECT value, ordinality FROM jsonb_array_elements(p_rows) WITH ORDINALITY LOOP
    v_result := public.tenant_import_row_preview(p_organization_id, v_row.value, COALESCE(v_units->(v_row.value->>'unitNumber'), '{}'));
    v_results := v_results || jsonb_build_array((v_result - 'unitId' - 'rent' - 'contractStartDate') || jsonb_build_object('row', v_row.ordinality));
  END LOOP;
  RETURN v_results;
END;
$$;
REVOKE ALL ON FUNCTION public.preview_tenant_import_rows(text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.preview_tenant_import_rows(text,text,jsonb) TO service_role;

CREATE FUNCTION public.tenant_import_job_command(
  p_organization_id text, p_actor_user_id text, p_command text,
  p_job_id text DEFAULT NULL, p_rows jsonb DEFAULT NULL, p_expected_offset integer DEFAULT 0
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp AS $$
DECLARE
  v_job public."ImportJob"%ROWTYPE;
  v_hash text;
  v_job_id text;
  v_entry jsonb;
  v_row jsonb;
  v_result jsonb;
  v_domain jsonb;
  v_results jsonb;
  v_offset integer;
  v_stop integer;
  v_index integer;
  v_error text;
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
  IF p_command = 'prepare' THEN
    -- Preview validation is part of creating the durable source. No business
    -- rows, accounts, invitations or outgoing messages are created here.
    PERFORM public.preview_tenant_import_rows(p_organization_id, p_actor_user_id, p_rows);
    v_hash := encode(extensions.digest(p_rows::text, 'sha256'), 'hex');
    v_job_id := gen_random_uuid()::text;
    INSERT INTO public."ImportJob" (id, "organizationId", "importType", "fileName", status, "totalRows", "rowResults",
      "createdByUserId", "startedAt", "sourceHash", "sourceRows", "sourceExpiresAt")
    VALUES (v_job_id, p_organization_id, 'tenants', 'import.csv', 'RUNNING', jsonb_array_length(p_rows), '[]',
      p_actor_user_id, clock_timestamp(), v_hash,
      (SELECT jsonb_agg(jsonb_build_object('row', ordinality, 'id', v_job_id || ':' || ordinality,
        'hash', encode(extensions.digest(value::text, 'sha256'), 'hex'), 'payload', value) ORDER BY ordinality)
        FROM jsonb_array_elements(p_rows) WITH ORDINALITY), clock_timestamp() + interval '7 days')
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
        BEGIN
          v_result := public.tenant_import_row_preview(p_organization_id, v_row);
          IF v_result->>'status' = 'created' THEN
            v_domain := public.register_existing_tenant(
              p_organization_id, v_result->>'unitId', v_row->>'firstName', v_row->>'lastName',
              NULLIF(v_row->>'email',''), NULLIF(v_row->>'phone',''), NULLIF(v_row->>'personalNumber',''),
              NULL, NULL, NULL, NULLIF(v_row->>'contractNumber',''), (v_result->>'contractStartDate')::timestamp,
              NULL, (v_result->>'rent')::numeric, NULL, 3, NULL,
              NULLIF(v_row->>'externalSystem',''), NULLIF(v_row->>'externalCustomerId',''), NULL, p_actor_user_id);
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
REVOKE ALL ON FUNCTION public.tenant_import_job_command(text,text,text,text,jsonb,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_import_job_command(text,text,text,text,jsonb,integer) TO service_role;

CREATE FUNCTION public.purge_expired_tenant_import_sources(p_limit integer DEFAULT 100)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_count integer;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'service_role_required' USING ERRCODE = '42501'; END IF;
  WITH candidates AS (SELECT id FROM public."ImportJob" WHERE "sourceRows" IS NOT NULL AND "sourceExpiresAt" <= clock_timestamp()
    ORDER BY "sourceExpiresAt", id FOR UPDATE SKIP LOCKED LIMIT GREATEST(1, LEAST(COALESCE(p_limit,100),1000)))
  UPDATE public."ImportJob" j SET "sourceRows" = NULL, "sourceExpiresAt" = NULL, status = 'FAILED', "finishedAt" = clock_timestamp()
    FROM candidates c WHERE j.id = c.id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.purge_expired_tenant_import_sources(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_tenant_import_sources(integer) TO service_role;

COMMIT;
