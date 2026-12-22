BEGIN;

-- K04. Compare terms on the server as well as in the upload screen.
CREATE FUNCTION public.same_import_contract(a jsonb,b jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT NULLIF(btrim(a->>'contractNumber'),'') IS NOT NULL AND
    ROW(a->>'contractNumber',a->>'unitNumber',a->>'propertyId',a->>'contractStartDate',
        a->>'contractEndDate',a->>'rent',a->>'deposit',a->>'noticePeriodMonths')
    IS NOT DISTINCT FROM
    ROW(b->>'contractNumber',b->>'unitNumber',b->>'propertyId',b->>'contractStartDate',
        b->>'contractEndDate',b->>'rent',b->>'deposit',b->>'noticePeriodMonths');
$$;
REVOKE ALL ON FUNCTION public.same_import_contract(jsonb,jsonb) FROM PUBLIC, anon, authenticated, service_role;

-- Called under the authorized job lock. All party inserts and receipts
-- are in a single subtransaction, including the primary registration.
CREATE FUNCTION public.apply_contract_group(p_org text,p_actor text,entries jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  head jsonb := entries->0->'payload';
  item jsonb;
  checked jsonb;
  matched jsonb;
  person text;
  receipt jsonb;
  results jsonb;
  n integer := jsonb_array_length(entries);
  unit_id text;
BEGIN
  IF n NOT BETWEEN 2 AND 50 OR head->>'partyRole' IS DISTINCT FROM 'TENANT'
    OR (head->>'partyCount')::int IS DISTINCT FROM n THEN RAISE EXCEPTION 'invalid_party_group' USING ERRCODE='PT409'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('tenant-import:' || p_org,0));
  checked := public.tenant_import_row_preview(p_org,head);
  unit_id := checked->>'unitId';
  IF unit_id IS NULL THEN RAISE EXCEPTION 'invalid_party_group' USING ERRCODE='PT409'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rental_offer_unit:' || unit_id,0));
  PERFORM 1 FROM public."Unit" WHERE id=unit_id AND "organizationId"=p_org FOR UPDATE;
  FOR i IN 0..n-1 LOOP
    item := entries->i->'payload';
    IF NOT public.same_import_contract(head,item)
      OR (i>0 AND (item->>'partyRole' IS DISTINCT FROM 'CO_TENANT' OR item ? 'partyCount')) THEN
      RAISE EXCEPTION 'invalid_party_group' USING ERRCODE='PT409';
    END IF;
    PERFORM 1 FROM public."Person" p WHERE p."organizationId"=p_org AND (
      lower(btrim(p.email))=NULLIF(lower(btrim(item->>'email')),'')
      OR NULLIF(regexp_replace(COALESCE(p."personalNumber",''),'[^0-9]','','g'),'')=
         NULLIF(regexp_replace(item->>'personalNumber','[^0-9]','','g'),'')
    ) ORDER BY p.id FOR UPDATE;
    checked := public.tenant_import_row_preview(p_org,item);
    IF checked->>'status' IS DISTINCT FROM 'created' OR checked->>'unitId' IS DISTINCT FROM unit_id
      OR checked->>'decision' IS DISTINCT FROM entries->i->>'decision' THEN
      RAISE EXCEPTION 'invalid_party_group' USING ERRCODE='PT409';
    END IF;
  END LOOP;
  receipt := public.apply_tenant_import_row(p_org,p_actor,head || jsonb_build_object('decision',entries->0->>'decision'));
  IF receipt->>'status' IS DISTINCT FROM 'created' THEN RAISE EXCEPTION 'invalid_party_group' USING ERRCODE='PT409'; END IF;
  results := jsonb_build_array(receipt);
  FOR i IN 1..n-1 LOOP
    item := entries->i->'payload';
    matched := public.registration_identity(p_org,item->>'email',item->>'personalNumber',item->>'externalSystem',item->>'externalCustomerId');
    person := matched->>'id';
    IF person IS NULL THEN
      person := gen_random_uuid()::text;
      INSERT INTO public."Person" (id,"organizationId","firstName","lastName",email,phone,"personalNumber")
        VALUES (person,p_org,btrim(item->>'firstName'),btrim(item->>'lastName'),NULLIF(lower(btrim(item->>'email')),''),
          NULLIF(btrim(item->>'phone'),''),NULLIF(regexp_replace(item->>'personalNumber','[^0-9]','','g'),''));
    ELSE
      PERFORM 1 FROM public."Person" p WHERE p.id=person AND p."organizationId"=p_org
        AND NOT p."protectedIdentity" AND p."gdprAnonymizedAt" IS NULL
        AND lower(btrim(p."firstName"))=lower(btrim(item->>'firstName'))
        AND lower(btrim(p."lastName"))=lower(btrim(item->>'lastName')) FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'invalid_party_group' USING ERRCODE='PT409'; END IF;
    END IF;
    IF EXISTS (SELECT FROM public."ContractParty" WHERE "contractId"=receipt->>'contractId' AND "personId"=person)
      THEN RAISE EXCEPTION 'invalid_party_group' USING ERRCODE='PT409'; END IF;
    INSERT INTO public."ContractParty" ("contractId","personId",role)
      VALUES (receipt->>'contractId',person,'CO_TENANT');
    IF NULLIF(item->>'externalCustomerId','') IS NOT NULL THEN
      INSERT INTO public."ExternalReference" ("organizationId","externalSystem","entityType","externalId","personId")
      VALUES (p_org,item->>'externalSystem','customer',item->>'externalCustomerId',person)
      ON CONFLICT ("organizationId","externalSystem","entityType","externalId") DO UPDATE SET "personId"=excluded."personId"
        WHERE "ExternalReference"."personId" IS NULL OR "ExternalReference"."personId"=excluded."personId";
      IF NOT FOUND THEN RAISE EXCEPTION 'invalid_party_group' USING ERRCODE='PT409'; END IF;
    END IF;
    INSERT INTO public."AuditEvent" ("organizationId","userId","actorType","actorId","action","entityType","entityId","after")
      VALUES (p_org,p_actor,'user',p_actor,'register_co_tenant','contract',receipt->>'contractId',jsonb_build_object('personId',person));
    results := results || jsonb_build_array(jsonb_build_object('status','created','message','Medhyresgäst registrerad.',
      'personId',person,'contractId',receipt->>'contractId'));
  END LOOP;
  RETURN results;
EXCEPTION WHEN SQLSTATE 'PT409' OR unique_violation OR check_violation THEN
  RETURN (SELECT jsonb_agg(jsonb_build_object('status','error','message','Avtalsgruppen måste granskas på nytt. Inga parter registrerades.'))
    FROM generate_series(1,n));
END;
$$;
REVOKE ALL ON FUNCTION public.apply_contract_group(text,text,jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.preview_tenant_import_rows(p_organization_id text, p_actor_user_id text, p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp AS $$
DECLARE
  v_group_start integer;
  v_group_end integer := 0;
  v_invalid boolean := false;
  v_count integer;
  v_seen_units jsonb := '{}';
  v_seen_numbers jsonb := '{}';
  v_number text;
  v_id text;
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
    IF v_row.ordinality>v_group_end THEN
      v_group_start := v_row.ordinality;
      v_count := COALESCE((v_row.value->>'partyCount')::integer,1);
      IF v_count NOT BETWEEN 1 AND 50 OR v_group_start+v_count-1>jsonb_array_length(p_rows)
        THEN RAISE EXCEPTION 'invalid_import_source' USING ERRCODE='22023'; END IF;
      v_group_end := v_group_start+v_count-1;
      v_invalid := v_count>1 AND v_row.value->>'partyRole' IS DISTINCT FROM 'TENANT';
      IF v_row.value->>'partyRole'='CO_TENANT' THEN
        v_result := jsonb_build_object('status','error','message','Medhyresgäst saknar huvudpart.');
      END IF;
    ELSIF v_row.value->>'partyRole' IS DISTINCT FROM 'CO_TENANT'
      OR NOT public.same_import_contract(p_rows->(v_group_start-1),v_row.value) THEN
      v_invalid := true;
    END IF;
    IF v_row.ordinality=v_group_start AND v_result->>'status' = 'created' THEN
      v_id := v_result->>'unitId';
      v_number := NULLIF(btrim(v_row.value->>'contractNumber'),'');
      IF v_seen_units ? v_id THEN
        v_result := jsonb_build_object('status','skipped','message',
          'Objektets avtalsperiod överlappar rad ' || (v_seen_units->>v_id) || '.');
      ELSIF v_seen_numbers ? v_number THEN
        v_result := jsonb_build_object('status','error','message',
          'Avtalsnumret används på rad ' || (v_seen_numbers->>v_number) || '.');
      ELSE
        v_seen_units := v_seen_units || jsonb_build_object(v_id, v_row.ordinality);
        IF v_number IS NOT NULL THEN v_seen_numbers := v_seen_numbers || jsonb_build_object(v_number, v_row.ordinality); END IF;
      END IF;
    END IF;
    v_results := v_results || jsonb_build_array((v_result - 'unitId' - 'rent' - 'contractStartDate') || jsonb_build_object('row', v_row.ordinality));
    IF v_result->>'status' IS DISTINCT FROM 'created' THEN v_invalid := true; END IF;
    IF v_row.ordinality=v_group_end AND v_count>1 AND v_invalid THEN
      FOR i IN v_group_start..v_group_end LOOP
        v_results := jsonb_set(v_results,ARRAY[(i-1)::text],jsonb_build_object('row',i,'status','error',
          'message','Granska alla parter och villkor på raderna '||v_group_start||'–'||v_group_end||'.'));
      END LOOP;
    END IF;
  END LOOP;
  RETURN v_results;
END;
$$;
REVOKE ALL ON FUNCTION public.preview_tenant_import_rows(text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.preview_tenant_import_rows(text,text,jsonb) TO service_role;



CREATE OR REPLACE FUNCTION public.tenant_import_job_command(
  p_organization_id text, p_actor_user_id text, p_command text,
  p_job_id text, p_rows jsonb, p_expected_offset integer, p_mapped_source_hash text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp AS $$
DECLARE
  v_job public."ImportJob"%ROWTYPE;
  v_decisions jsonb;
  v_preview jsonb;
  v_decision text;
  v_hash text;
  v_job_id text;
  v_entry jsonb;
  v_row jsonb;
  v_result jsonb;
  v_results jsonb;
  v_offset integer;
  v_stop integer;
  v_group_results jsonb;
  v_group_start integer;
  v_count integer;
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
    -- Keep legacy arrays valid. Signed decisions are sidecars so neither
    -- source identity nor the original row hashes change between previews.
    IF jsonb_typeof(p_rows) = 'object' THEN
      v_decisions := p_rows->'decisions';
      p_rows := p_rows->'rows';
      IF jsonb_typeof(v_decisions) IS DISTINCT FROM 'array'
        OR jsonb_array_length(v_decisions) IS DISTINCT FROM jsonb_array_length(p_rows)
        OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_decisions) d WHERE d ~ '^[0-9a-f]{64}$')
        OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_decisions) d WHERE d IS NULL OR d !~ '^(error|skipped|[0-9a-f]{64})$')
      THEN RAISE EXCEPTION 'invalid_import_decisions' USING ERRCODE='22023'; END IF;
    END IF;
    v_preview := public.preview_tenant_import_rows(p_organization_id, p_actor_user_id, p_rows);
    v_hash := encode(extensions.digest(p_rows::text, 'sha256'), 'hex');
    v_job_id := gen_random_uuid()::text;
    INSERT INTO public."ImportJob" (id, "organizationId", "importType", "fileName", status, "totalRows", "rowResults",
      "createdByUserId", "startedAt", "sourceHash", "sourceRows", "sourceExpiresAt", "mappedSourceHash")
    VALUES (v_job_id, p_organization_id, 'tenants', 'import.csv', 'RUNNING', jsonb_array_length(p_rows), '[]',
      p_actor_user_id, clock_timestamp(), v_hash,
      (SELECT jsonb_agg(jsonb_build_object('row', ordinality, 'id', v_job_id || ':' || ordinality,
        'hash', encode(extensions.digest(value::text, 'sha256'), 'hex'), 'payload', value,
        'decision', v_decisions->>(ordinality::int-1),
        'reviewMessage', CASE WHEN v_decisions->>(ordinality::int-1) IN ('error','skipped')
          THEN CASE WHEN v_preview->(ordinality::int-1)->>'status' = v_decisions->>(ordinality::int-1)
            THEN v_preview->(ordinality::int-1)->>'message' ELSE 'Underlaget har ändrats. Granska raden igen.' END END)
        ORDER BY ordinality)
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
        v_decision := v_entry->>'decision';
        IF v_row ? 'partyCount' THEN
          v_count := (v_row->>'partyCount')::integer;
          IF v_count NOT BETWEEN 2 AND 50 OR v_index+v_count>v_job."totalRows"
            THEN RAISE EXCEPTION 'invalid_import_source' USING ERRCODE='22023'; END IF;
          -- Stop before the primary party if the last member would cross
          -- this checkpoint. The next batch starts with the complete group.
          IF v_index+v_count>v_stop THEN v_stop:=v_index; EXIT; END IF;
          v_group_start := v_index;
          v_group_results := public.apply_contract_group(p_organization_id,p_actor_user_id,
            (SELECT jsonb_agg(v_job."sourceRows"->n ORDER BY n) FROM generate_series(v_index,v_index+v_count-1) n));
        END IF;
        IF v_group_results IS NOT NULL THEN
          v_result := v_group_results->(v_index-v_group_start);
          IF v_index=v_group_start+v_count-1 THEN v_group_results:=NULL; END IF;
        ELSIF v_row->>'partyRole'='CO_TENANT' THEN
          v_result:=jsonb_build_object('status','error','message','Medhyresgästen kräver en fullständig avtalsgrupp.');
        ELSIF v_decision IN ('error','skipped') THEN
          v_result := jsonb_build_object('status',v_decision,'message',v_entry->>'reviewMessage');
        ELSE
          IF v_decision IS NOT NULL THEN v_row := v_row || jsonb_build_object('decision',v_decision); END IF;
          v_result := public.apply_tenant_import_row(p_organization_id, p_actor_user_id, v_row);
        END IF;
        v_result := (v_result - 'unitId' - 'rent' - 'contractStartDate') || jsonb_build_object(
          'reviewRequired',v_decision IS NOT NULL, 'row', v_index + 1, 'rowId', v_entry->>'id', 'sourceHash', v_entry->>'hash');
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

CREATE OR REPLACE FUNCTION public.review_tenant_import_source(
  p_organization_id text, p_actor_user_id text, p_job_id text,
  p_rows jsonb, p_mapped_source_hash text, p_row_number integer, p_attempt uuid
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp AS $$
DECLARE
  v_job jsonb;
  v_saved jsonb;
  v_review text;
  v_claim record;
  v_result jsonb;
  v_results jsonb;
  v_row jsonb;
  v_index integer := p_row_number - 1;
BEGIN
  -- The canonical read authorizes the actor and locks the job.
  v_job := public.tenant_import_job_command(p_organization_id, p_actor_user_id, 'read', p_job_id);
  IF jsonb_typeof(p_rows) = 'object' THEN
    v_review := p_rows->>'decision';
    p_rows := p_rows->'rows';
  END IF;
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
  IF COALESCE(v_saved->>'status','') NOT IN ('skipped','error') THEN
    RAISE EXCEPTION 'import_row_not_reconsiderable' USING ERRCODE = '22023';
  END IF;
  v_row := p_rows->v_index;
  IF v_row ? 'partyCount' OR v_row->>'partyRole'='CO_TENANT' THEN
    RAISE EXCEPTION 'import_group_requires_review' USING ERRCODE='PT409';
  END IF;
  IF v_saved->>'sourceHash' IS DISTINCT FROM encode(extensions.digest(v_row::text, 'sha256'), 'hex') THEN
    RAISE EXCEPTION 'import_source_changed' USING ERRCODE = 'PT409';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tenant-import:' || p_organization_id, 0));
  IF COALESCE((v_saved->>'reviewRequired')::boolean,false) AND COALESCE(v_review,'') !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'import_source_changed' USING ERRCODE='PT409';
  END IF;
  IF v_review IS NOT NULL THEN v_row := v_row || jsonb_build_object('decision',v_review); END IF;
  v_result := public.apply_tenant_import_row(p_organization_id, p_actor_user_id, v_row);
  v_result := (v_result - 'unitId' - 'rent' - 'contractStartDate') || jsonb_build_object(
    'reviewRequired',v_review IS NOT NULL, 'row', p_row_number, 'rowId', v_saved->>'rowId', 'sourceHash', v_saved->>'sourceHash', 'reconsideredAt', clock_timestamp());
  v_results := jsonb_set(v_results, ARRAY[v_index::text], v_result, false);
  UPDATE public."ImportJob" SET "rowResults" = v_results,
    "successRows" = (SELECT count(*) FROM jsonb_array_elements(v_results) r WHERE r->>'status' = 'created'),
    "errorRows" = (SELECT count(*) FROM jsonb_array_elements(v_results) r WHERE r->>'status' = 'error'),
    "skippedRows" = (SELECT count(*) FROM jsonb_array_elements(v_results) r WHERE r->>'status' = 'skipped'),
    status = CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(v_results) r WHERE r->>'status' = 'error')
      THEN 'COMPLETED_WITH_ERRORS'::public."ImportJobStatus" ELSE 'COMPLETED'::public."ImportJobStatus" END
  WHERE id = p_job_id AND "organizationId" = p_organization_id;
  PERFORM public.write_audit_event(p_organization_id, 'tenant_import_row_reconsidered', 'import_job', p_job_id,
    jsonb_build_object('row', p_row_number, 'status', v_saved->>'status'),
    jsonb_build_object('row', p_row_number, 'status', v_result->>'status'), 'user', p_actor_user_id, NULL);
  PERFORM public.complete_idempotent_operation(v_claim."recordId", 200, jsonb_build_object('row', p_row_number));
  RETURN public.tenant_import_job_command(p_organization_id, p_actor_user_id, 'read', p_job_id);
END;
$$;
REVOKE ALL ON FUNCTION public.review_tenant_import_source(text,text,text,jsonb,text,integer,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_tenant_import_source(text,text,text,jsonb,text,integer,uuid) TO service_role;

-- A blank contact does not justify accepting another person's address.
DO $guard$
DECLARE prior text; updated text;
BEGIN
  SELECT pg_get_functiondef(oid) INTO STRICT prior FROM pg_proc WHERE pronamespace='public'::regnamespace
    AND proname='upsert_external_customer';
  updated:=replace(prior,'IF v_email IS NOT NULL AND EXISTS (SELECT FROM public."Person" p WHERE p.id=v_person_id',
    $body$IF v_email IS NOT NULL AND EXISTS (SELECT FROM public."Person" p WHERE p."organizationId"=p_organization_id
      AND p.id<>v_person_id AND lower(btrim(p.email))=v_email) THEN
      RAISE EXCEPTION 'customer_review_required' USING ERRCODE='PT409';
    END IF;
    IF v_email IS NOT NULL AND EXISTS (SELECT FROM public."Person" p WHERE p.id=v_person_id$body$);
  IF updated=prior THEN RAISE EXCEPTION 'customer_predecessor_mismatch'; END IF;
  EXECUTE updated;
END
$guard$;
COMMIT;
