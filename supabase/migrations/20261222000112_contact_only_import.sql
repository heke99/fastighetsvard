BEGIN;

-- K01. Conservative contact-only workflow. No implied tenant role. An uncertain
-- row blocks the file and must be reviewed separately. No updates of people.
CREATE FUNCTION public.import_contacts_only(
  p_org text, p_actor text, p_rows jsonb, p_expected text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, extensions, pg_temp AS $$
DECLARE
  v_hash text;
  v_decision text;
  v_previous text;
  v_job text := gen_random_uuid()::text;
  v_conflicts integer[] := '{}';
  v_new integer := 0;
  v_row record;
  v_refs jsonb := '[]';
  v_person text;
  v_match boolean;
BEGIN
  PERFORM public.assert_service_role();
  IF NOT EXISTS (
    SELECT 1 FROM public."User" u JOIN public."UserRole" ur ON ur."userId"=u.id AND ur."propertyId" IS NULL
      JOIN public."Role" r ON r.id=ur."roleId" AND (r."organizationId" IS NULL OR r."organizationId"=p_org)
      JOIN public."RolePermission" rp ON rp."roleId"=r.id
    WHERE u.id=p_actor AND u."organizationId"=p_org AND u."isActive"
      AND u."staffDeactivatedAt" IS NULL AND u."supplierId" IS NULL
    HAVING bool_or(rp.permission IN ('*','imports:*','imports:create'))
       AND bool_or(rp.permission IN ('*','imports:contacts'))
  ) THEN RAISE EXCEPTION 'import_permission_denied' USING ERRCODE='42501'; END IF;
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 2000
    OR octet_length(p_rows::text)>2000000 THEN RAISE EXCEPTION 'invalid_import_source' USING ERRCODE='22023'; END IF;
  v_hash := encode(extensions.digest(p_rows::text,'sha256'),'hex');
  IF p_expected IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('tenant-import:'||p_org,0));
    SELECT id INTO v_previous FROM public."ImportJob"
      WHERE "organizationId"=p_org AND "importType"='contacts' AND "sourceHash"=v_hash AND status='COMPLETED';
    IF FOUND THEN RETURN jsonb_build_object('groupId',v_previous,'replayed',true,'created',0,'conflicts','[]'::jsonb); END IF;
    -- Serialize with external customer commands. Always lock references before email.
    PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array('external-customer',p_org,
      v->>'externalSystem',v->>'externalCustomerId')::text,0))
      FROM jsonb_array_elements(p_rows) v ORDER BY v->>'externalSystem',v->>'externalCustomerId';
    PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array('customer-email',p_org,v->>'email')::text,0))
      FROM jsonb_array_elements(p_rows) v ORDER BY v->>'email';
  END IF;
  FOR v_row IN SELECT value AS item, ordinality AS n,
    count(*) OVER (PARTITION BY value->>'externalSystem',value->>'externalCustomerId') AS ids,
    count(*) OVER (PARTITION BY lower(btrim(value->>'email'))) AS emails
    FROM jsonb_array_elements(p_rows) WITH ORDINALITY ORDER BY ordinality
  LOOP
    IF v_row.ids<>1 OR v_row.emails<>1 OR jsonb_typeof(v_row.item) IS DISTINCT FROM 'object'
      OR EXISTS (SELECT 1 FROM unnest(ARRAY['firstName','lastName','externalCustomerId','externalSystem','email']) k
        WHERE jsonb_typeof(v_row.item->k) IS DISTINCT FROM 'string' OR length(btrim(v_row.item->>k)) NOT BETWEEN 1 AND 254
          OR btrim(v_row.item->>k)<>v_row.item->>k)
      OR v_row.item->>'email' !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
      OR v_row.item->>'email' <> lower(v_row.item->>'email') OR length(v_row.item->>'phone')>50 THEN
      v_conflicts := array_append(v_conflicts,v_row.n::integer);
      CONTINUE;
    END IF;
    SELECT er."personId",NOT p."protectedIdentity" AND p."gdprAnonymizedAt" IS NULL
      AND lower(p."firstName")=lower(v_row.item->>'firstName') AND lower(p."lastName")=lower(v_row.item->>'lastName')
      AND lower(btrim(p.email))=v_row.item->>'email'
      AND coalesce(p.phone,'')=coalesce(v_row.item->>'phone','')
    INTO v_person,v_match FROM public."ExternalReference" er
      LEFT JOIN public."Person" p ON p.id=er."personId" AND p."organizationId"=p_org
    WHERE er."organizationId"=p_org AND er."entityType"='customer'
      AND er."externalSystem"=v_row.item->>'externalSystem' AND er."externalId"=v_row.item->>'externalCustomerId';
    IF (FOUND AND v_match IS NOT TRUE) OR EXISTS (SELECT 1 FROM public."Person" p
      WHERE p."organizationId"=p_org AND p.id IS DISTINCT FROM v_person AND lower(btrim(p.email))=v_row.item->>'email') THEN
      v_conflicts := array_append(v_conflicts,v_row.n::integer);
    ELSE
      IF v_person IS NULL THEN v_new := v_new+1; END IF;
      v_refs := v_refs || jsonb_build_array(jsonb_build_object('row',v_row.n,'personId',v_person));
    END IF;
  END LOOP;
  IF cardinality(v_conflicts)>0 THEN RETURN jsonb_build_object('created',0,'conflicts',v_conflicts); END IF;
  v_decision := encode(extensions.digest(jsonb_build_array(v_hash,v_refs)::text,'sha256'),'hex');
  IF p_expected IS NULL THEN RETURN jsonb_build_object('new',v_new,'decision',v_decision,'conflicts','[]'::jsonb); END IF;
  IF p_expected<>v_decision THEN RAISE EXCEPTION 'import_source_changed' USING ERRCODE='PT409'; END IF;

  FOR v_row IN SELECT value AS item, ordinality::integer AS n FROM jsonb_array_elements(p_rows) WITH ORDINALITY LOOP
    IF v_refs->(v_row.n-1)->>'personId' IS NOT NULL THEN CONTINUE; END IF;
    v_person := gen_random_uuid()::text;
    INSERT INTO public."Person" (id,"organizationId","firstName","lastName",email,phone)
      VALUES (v_person,p_org,v_row.item->>'firstName',v_row.item->>'lastName',v_row.item->>'email',nullif(v_row.item->>'phone',''));
    INSERT INTO public."ExternalReference" (id,"organizationId","externalSystem","entityType","externalId","personId","syncStatus")
      VALUES (gen_random_uuid()::text,p_org,v_row.item->>'externalSystem','customer',v_row.item->>'externalCustomerId',v_person,'synced');
    v_refs := jsonb_set(v_refs,ARRAY[(v_row.n-1)::text,'personId'],to_jsonb(v_person));
  END LOOP;
  INSERT INTO public."ImportJob" (id,"organizationId","importType",status,"createdByUserId","sourceHash","totalRows",
    "successRows","skippedRows","rowResults","startedAt","finishedAt")
    VALUES (v_job,p_org,'contacts','COMPLETED',p_actor,v_hash,jsonb_array_length(p_rows),
      v_new,jsonb_array_length(p_rows)-v_new,v_refs,transaction_timestamp(),clock_timestamp());
  PERFORM public.write_audit_event(p_org,'contact_import','import_job',v_job,NULL,
    jsonb_build_object('created',v_new,'total',jsonb_array_length(p_rows)),'user',p_actor,NULL);
  RETURN jsonb_build_object('groupId',v_job,'created',v_new,'conflicts','[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.import_contacts_only(text,text,jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.import_contacts_only(text,text,jsonb,text) TO service_role;
COMMIT;
