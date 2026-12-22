BEGIN;
SET LOCAL lock_timeout='5s';

-- K05/K30: a PostgREST computed column usable on the embedded Contract.
CREATE FUNCTION public.current_tenancy(c public."Contract")
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT c.status='ACTIVE' AND public.rental_period_is_current(
    c."startDate", c."endDate", c."confirmedTerminationEndsOn"::timestamp);
$$;
REVOKE ALL ON FUNCTION public.current_tenancy(public."Contract") FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.current_tenancy(public."Contract") TO service_role;

CREATE OR REPLACE VIEW public.api_tenant_catalog WITH (security_invoker=true) AS
SELECT p.id,p."organizationId",p."firstName",p."lastName",p.email,p.phone,p."isCompany",
  p."companyName",p.address,p."postalCode",p.city,p.country,p."createdAt",p."updatedAt",
  EXISTS (
    SELECT FROM public."ContractParty" cp JOIN public."Contract" c ON c.id=cp."contractId"
    WHERE cp."personId"=p.id AND cp.role IN ('TENANT','CO_TENANT')
      AND c."organizationId"=p."organizationId" AND public.current_tenancy(c)
  ) AS "hasActiveContract"
FROM public."Person" p
WHERE NOT p."protectedIdentity" AND (
  EXISTS (SELECT FROM public."PersonRole" pr WHERE pr."personId"=p.id AND pr.role='TENANT')
  OR EXISTS (
    SELECT FROM public."ContractParty" cp JOIN public."Contract" c ON c.id=cp."contractId"
    WHERE cp."personId"=p.id AND cp.role IN ('TENANT','CO_TENANT') AND c."organizationId"=p."organizationId"
  )
);

-- K54: separate source, accessible only through the audited server path.
CREATE VIEW public.admin_protected_person_catalog WITH (security_invoker=true,security_barrier=true) AS
SELECT id,"organizationId","firstName","lastName",email,phone,"protectedIdentity","createdAt",
  lower(concat_ws(' ', "firstName","lastName",email)) AS "searchText"
FROM public."Person" WHERE "protectedIdentity";
REVOKE ALL ON public.admin_protected_person_catalog FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.admin_protected_person_catalog TO service_role;

-- K39/K40: require a human decision, never withdraw an offer or close a listing.
CREATE FUNCTION public.registration_conflict(p_org text, p_unit text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT FROM public."Reservation" r
    WHERE r."organizationId"=p_org AND r."unitId"=p_unit AND r.status='ACTIVE'
  ) OR EXISTS (
    SELECT FROM public."Listing" l
    WHERE l."organizationId"=p_org AND l."unitId"=p_unit AND (
      l.status IN ('PUBLISHED','SCHEDULED','PAUSED')
      OR EXISTS (SELECT FROM public."Offer" o WHERE o."listingId"=l.id AND o."organizationId"=p_org
        AND o.status='SENT' AND o."expiresAt">CURRENT_TIMESTAMP)
      OR EXISTS (SELECT FROM public."Application" a WHERE a."listingId"=l.id AND a."organizationId"=p_org
        AND a.status IN ('SUBMITTED','RECEIVED','UNDER_REVIEW','NEEDS_SUPPLEMENT','QUALIFIED',
          'VIEWING_OFFERED','VIEWING_BOOKED','OFFER_SENT','ACCEPTED','CONTRACT_SENT'))
      OR EXISTS (SELECT FROM public."Viewing" v WHERE v."listingId"=l.id AND v."organizationId"=p_org
        AND v."cancelledAt" IS NULL AND v."endsAt">CURRENT_TIMESTAMP)
    )
  );
$$;
REVOKE ALL ON FUNCTION public.registration_conflict(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registration_conflict(text,text) TO service_role;

-- K42: one counter lock for manual and generated numbers. Keep legacy
-- unpadded identifiers reserved, and do not truncate counters after 999999.
CREATE FUNCTION public.allocate_contract_number(p_org text, p_manual text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  prefix text := 'HK-' || to_char(CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm','YYYY') || '-';
  seq integer;
  candidate text := NULLIF(btrim(p_manual),'');
BEGIN
  INSERT INTO public."Counter" ("organizationId","key","value")
    VALUES (p_org,'contract',0) ON CONFLICT ("organizationId","key") DO NOTHING;
  SELECT "value" INTO STRICT seq FROM public."Counter"
    WHERE "organizationId"=p_org AND "key"='contract' FOR UPDATE;
  IF candidate IS NOT NULL THEN
    IF EXISTS (SELECT FROM public."Contract" WHERE "organizationId"=p_org AND "contractNumber"=candidate)
      THEN RAISE EXCEPTION 'contract_number_exists'; END IF;
    RETURN candidate;
  END IF;
  LOOP
    seq := seq+1;
    candidate := prefix || lpad(seq::text,greatest(6,length(seq::text)),'0');
    EXIT WHEN NOT EXISTS (SELECT FROM public."Contract" WHERE "organizationId"=p_org
      AND "contractNumber" IN (candidate,prefix||seq));
  END LOOP;
  UPDATE public."Counter" SET "value"=seq WHERE "organizationId"=p_org AND "key"='contract';
  RETURN candidate;
END;
$$;
REVOKE ALL ON FUNCTION public.allocate_contract_number(text,text) FROM PUBLIC, anon, authenticated, service_role;

-- K45: include the confirmed notice end everywhere.
CREATE OR REPLACE VIEW public.contract_registration_unit_choices WITH (security_invoker = true) AS
SELECT u.id, u."organizationId", u."unitNumber", u.address, u.city, u.rent, u.deposit, u."noticePeriodMonths", u.status
FROM public."Unit" u
WHERE public.tenant_registration_block(u.type, u.status) IS NULL
AND NOT public.registration_conflict(u."organizationId",u.id)
AND NOT EXISTS (
  SELECT 1 FROM public."Contract" c
  WHERE c."organizationId" = u."organizationId" AND c."unitId" = u.id
    AND c.status IN ('ACTIVE','SIGNED','SENT_FOR_SIGNING','PARTIALLY_SIGNED')
    AND (LEAST(c."endDate"::date,c."confirmedTerminationEndsOn") IS NULL OR LEAST(c."endDate"::date,c."confirmedTerminationEndsOn") >= (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date)
);
REVOKE ALL ON public.contract_registration_unit_choices FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.contract_registration_unit_choices TO service_role;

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
SET search_path = pg_catalog, public, auth, pg_temp
AS $function$
DECLARE
  v_unit public."Unit"%ROWTYPE;
  v_person public."Person"%ROWTYPE;
  v_person_id text;
  v_match jsonb;
  v_person_created boolean := false;
  v_contract_id text := gen_random_uuid()::text;
  v_contract_number text := NULLIF(trim(p_contract_number), '');
  v_email text := NULLIF(lower(trim(p_email)), '');
  v_personal_number text := NULLIF(regexp_replace(COALESCE(p_personal_number, ''), '[^0-9]', '', 'g'), '');
  v_contract_type public."ContractType";
BEGIN
  IF COALESCE(auth.role(),'') <> 'service_role' THEN RAISE EXCEPTION 'service_role_required'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tenant-import:' || p_organization_id, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('rental_offer_unit:' || p_unit_id, 0));
  SELECT * INTO v_unit
  FROM public."Unit"
  WHERE "id" = p_unit_id AND "organizationId" = p_organization_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unit_not_found'; END IF;
  CASE public.tenant_registration_block(v_unit.type, v_unit.status)
    WHEN 'unit_type_not_rentable' THEN RAISE EXCEPTION 'unit_type_not_rentable' USING ERRCODE = '22023';
    WHEN 'unit_manual_review' THEN RAISE EXCEPTION 'unit_manual_review' USING ERRCODE = '22023';
    ELSE NULL;
  END CASE;
  IF p_notice_period_months NOT BETWEEN 0 AND 36 THEN RAISE EXCEPTION 'invalid_notice_period'; END IF;
  IF (NULLIF(btrim(p_external_customer_id),'') IS NOT NULL OR NULLIF(btrim(p_external_contract_id),'') IS NOT NULL)
    AND NULLIF(btrim(p_external_system),'') IS NULL THEN RAISE EXCEPTION 'external_system_missing'; END IF;
  IF v_email IS NOT NULL AND v_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' THEN
    RAISE EXCEPTION 'invalid_tenant_email';
  END IF;
  IF p_contract_start_date IS NULL OR p_contract_end_date < p_contract_start_date THEN
    RAISE EXCEPTION 'invalid_contract_period' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public."Contract" c
    WHERE c."unitId" = p_unit_id
      AND c."status" IN ('ACTIVE','SIGNED','SENT_FOR_SIGNING','PARTIALLY_SIGNED')
      AND (LEAST(c."endDate"::date,c."confirmedTerminationEndsOn") IS NULL OR LEAST(c."endDate"::date,c."confirmedTerminationEndsOn") >= p_contract_start_date::date)
      AND (p_contract_end_date IS NULL OR c."startDate"::date <= p_contract_end_date::date)
  ) THEN RAISE EXCEPTION 'unit_has_binding_contract'; END IF;

  IF public.registration_conflict(p_organization_id,p_unit_id) THEN
    RAISE EXCEPTION 'unit_rental_review';
  END IF;

  PERFORM 1 FROM public."Person"
  WHERE "organizationId" = p_organization_id AND (
    lower(trim("email")) = v_email
    OR NULLIF(regexp_replace(COALESCE("personalNumber", ''), '[^0-9]', '', 'g'), '') = v_personal_number
  )
  ORDER BY "id"
  FOR UPDATE;

  v_match := public.resolve_tenant_import_identity(p_organization_id, v_email, v_personal_number);
  IF v_match IS NOT NULL AND (
    lower(trim(v_match->>'firstName')) IS DISTINCT FROM lower(trim(p_first_name))
    OR lower(trim(v_match->>'lastName')) IS DISTINCT FROM lower(trim(p_last_name))
  ) THEN RAISE EXCEPTION 'tenant_identity_conflict' USING ERRCODE='23514'; END IF;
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

  v_contract_number := public.allocate_contract_number(p_organization_id,v_contract_number);

  v_contract_type := public.contract_type_for_unit(v_unit."type");
  INSERT INTO public."Contract" (
    "id", "organizationId", "unitId", "contractNumber", "type", "status",
    "startDate", "endDate", "noticePeriodMonths", "rent", "deposit",
    "invoiceReference", "isImported", "activatedAt"
  ) VALUES (
    v_contract_id, p_organization_id, p_unit_id, v_contract_number,
    v_contract_type, 'ACTIVE', p_contract_start_date, p_contract_end_date,
    COALESCE(p_notice_period_months, 3), p_rent, p_deposit,
    p_invoice_reference, true,
    CASE WHEN public.rental_period_is_current(p_contract_start_date,p_contract_end_date,NULL)
      THEN CURRENT_TIMESTAMP AT TIME ZONE 'UTC' END
  );
  INSERT INTO public."ContractParty" (
    "contractId", "personId", "role", "signedAt", "signatureMethod"
  ) VALUES (
    v_contract_id, v_person_id, 'TENANT', NULL, NULL
  );
  INSERT INTO public."ContractVersion" (
    "contractId", "versionNumber", "content", "createdByUserId"
  ) VALUES (
    v_contract_id, 1,
    jsonb_build_object(
      'rent', p_rent,
      'startDate', p_contract_start_date,
      'endDate', p_contract_end_date, 'deposit', p_deposit, 'noticePeriodMonths', COALESCE(p_notice_period_months,3),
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
    'personCreated', v_person_created,
    'hasAccount', EXISTS (SELECT 1 FROM public."User" WHERE "organizationId" = p_organization_id AND "personId" = v_person_id)
  );
END
$function$;

CREATE OR REPLACE FUNCTION public.tenant_import_row_preview(p_organization_id text, p_row jsonb, p_unit_state jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp AS $$
DECLARE
  v_unit_id text;
  v_block text;
  v_status text;
  v_unit_count integer;
  v_start date;
  v_rent numeric;
  v_deposit numeric;
  v_notice integer;
  v_property text := NULLIF(btrim(p_row->>'propertyId'),'');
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
  IF p_unit_state IS NULL OR v_property IS NOT NULL THEN
    SELECT count(*), min(id) INTO v_unit_count, v_unit_id FROM public."Unit"
      WHERE "organizationId" = p_organization_id AND "unitNumber" = p_row->>'unitNumber'
        AND (v_property IS NULL OR "propertyId"=v_property);
  ELSE
    v_unit_count := COALESCE((p_unit_state->>'count')::integer, 0);
    v_unit_id := p_unit_state->>'id';
  END IF;
  IF v_unit_count = 0 THEN RETURN jsonb_build_object('status', 'error', 'message', 'Objektet finns inte.'); END IF;
  IF v_unit_count <> 1 THEN RETURN jsonb_build_object('status', 'error', 'message', 'Objektsnumret är inte unikt. Ange ett entydigt objektsnummer.'); END IF;
  SELECT public.tenant_registration_block(type,status), status::text,deposit,COALESCE("noticePeriodMonths",3) INTO v_block,v_status,v_deposit,v_notice
    FROM public."Unit" WHERE id=v_unit_id AND "organizationId"=p_organization_id AND "unitNumber"=p_row->>'unitNumber';
  IF NOT FOUND THEN RETURN jsonb_build_object('status','error','message','Objektet har ändrats. Granska raden igen.'); END IF;
  IF v_block = 'unit_type_not_rentable' THEN RETURN jsonb_build_object('status','error','message','Objektstypen kan inte hyras ut.'); END IF;
  IF v_block = 'unit_manual_review' THEN RETURN jsonb_build_object('status','error','message',
    'Objektet kräver manuell kontroll (' || COALESCE(v_status,'okänd status') || '). Inget avtal skapas.'); END IF;
  IF NULLIF(btrim(p_row->>'externalCustomerId'),'') IS NOT NULL AND NULLIF(btrim(p_row->>'externalSystem'),'') IS NULL THEN
    RETURN jsonb_build_object('status','error','message','Ange externt system för kund-ID.');
  END IF;
  IF NULLIF(btrim(p_row->>'email'),'') IS NOT NULL AND btrim(p_row->>'email') !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' THEN
    RETURN jsonb_build_object('status','error','message','Ogiltig e-postadress.');
  END IF;
  IF EXISTS (SELECT 1 FROM public."Contract" WHERE "organizationId" = p_organization_id AND "unitId" = v_unit_id
    AND status IN ('ACTIVE','SIGNED','SENT_FOR_SIGNING','PARTIALLY_SIGNED')
    AND (LEAST("endDate"::date,"confirmedTerminationEndsOn") IS NULL OR LEAST("endDate"::date,"confirmedTerminationEndsOn") >= v_start)) THEN
    RETURN jsonb_build_object('status', 'skipped', 'message', 'Objektet har redan ett aktivt eller bindande avtal.');
  END IF;
  IF public.registration_conflict(p_organization_id,v_unit_id) THEN
    RETURN jsonb_build_object('status','error','message','Granska annons, visning, ansökan, erbjudande eller reservation före registrering.');
  END IF;
  IF EXISTS (SELECT 1 FROM public."Contract" WHERE "organizationId"=p_organization_id
      AND "contractNumber"=NULLIF(btrim(p_row->>'contractNumber'),'')) THEN
    RETURN jsonb_build_object('status','error','message','Avtalsnumret finns redan.');
  END IF;
  BEGIN
    v_match := public.resolve_tenant_import_identity(p_organization_id, p_row->>'email', p_row->>'personalNumber');
    IF v_match IS NOT NULL AND (
      lower(trim(v_match->>'firstName')) IS DISTINCT FROM lower(trim(p_row->>'firstName'))
      OR lower(trim(v_match->>'lastName')) IS DISTINCT FROM lower(trim(p_row->>'lastName'))
    ) THEN RAISE EXCEPTION 'tenant_identity_conflict' USING ERRCODE='23514'; END IF;
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'tenant_identity_conflict' THEN RAISE; END IF;
    RETURN jsonb_build_object('status', 'error', 'message', 'E-postadressen och personnumret stämmer inte överens. Kontrollera personuppgifterna innan import.');
  END;
  IF EXISTS (SELECT 1 FROM public."ExternalReference"
      WHERE "organizationId" = p_organization_id AND "entityType" = 'customer'
      AND "externalSystem" = NULLIF(p_row->>'externalSystem','') AND "externalId" = NULLIF(p_row->>'externalCustomerId','')
      AND "personId" IS NOT NULL AND "personId" IS DISTINCT FROM v_match->>'id') THEN
    RETURN jsonb_build_object('status','error','message','Externt kund-ID är redan kopplat till en annan person.');
  END IF;
  v_message := CASE WHEN v_match IS NULL THEN 'OK – ny person skapas.' ELSE 'OK – befintlig person matchad.' END;
  RETURN jsonb_build_object('status', 'created', 'message',
    v_message || format(' Objektets villkor: %s mån uppsägning, deposition %s, tills vidare.',
      v_notice, COALESCE(v_deposit::text || ' kr','ej angiven')),
    'decision',encode(extensions.digest(jsonb_build_array(v_match,v_unit_id,v_status,v_deposit,v_notice)::text,'sha256'),'hex'),
    'deposit',v_deposit,'noticePeriodMonths',v_notice,'unitId', v_unit_id, 'rent', v_rent, 'contractStartDate', v_start);
END;
$$;
REVOKE ALL ON FUNCTION public.tenant_import_row_preview(text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_import_row_preview(text,jsonb,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.preview_tenant_import_rows(p_organization_id text, p_actor_user_id text, p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp AS $$
DECLARE
  -- Imported periods have no end date. Two valid rows on the same unit
  -- always overlap. Keep reservations for the complete file, not just 50 rows.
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
    IF v_result->>'status' = 'created' THEN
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
  END LOOP;
  RETURN v_results;
END;
$$;
REVOKE ALL ON FUNCTION public.preview_tenant_import_rows(text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.preview_tenant_import_rows(text,text,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.apply_tenant_import_row(p_org text, p_actor text, v_row jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_result jsonb;
  v_domain jsonb;
  v_error text;
BEGIN
  BEGIN
    v_result := public.tenant_import_row_preview(p_org, v_row);
    IF v_result->>'status' = 'created' THEN
      -- Same lock order as registration. Re-read terms under the unit lock.
      PERFORM pg_advisory_xact_lock(hashtextextended('tenant-import:' || p_org,0));
      PERFORM pg_advisory_xact_lock(hashtextextended('rental_offer_unit:' || (v_result->>'unitId'),0));
      PERFORM 1 FROM public."Unit" WHERE id=v_result->>'unitId' AND "organizationId"=p_org
        AND "unitNumber"=v_row->>'unitNumber'
        AND (NULLIF(btrim(v_row->>'propertyId'),'') IS NULL OR "propertyId"=btrim(v_row->>'propertyId'))
        AND deposit IS NOT DISTINCT FROM (v_result->>'deposit')::numeric
        AND COALESCE("noticePeriodMonths",3)=(v_result->>'noticePeriodMonths')::integer FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'unit_manual_review'; END IF;
      IF v_row ? 'decision' THEN
        v_result := public.tenant_import_row_preview(p_org,v_row);
        IF v_result->>'status' IS DISTINCT FROM 'created' OR v_row->>'decision' IS DISTINCT FROM v_result->>'decision' THEN
          RETURN jsonb_build_object('status','error','message','Person, objekt eller villkor har ändrats. Granska raden igen.');
        END IF;
      END IF;
      v_domain := public.register_existing_tenant(
        p_org, v_result->>'unitId', v_row->>'firstName', v_row->>'lastName',
        NULLIF(v_row->>'email',''), NULLIF(v_row->>'phone',''), NULLIF(v_row->>'personalNumber',''),
        NULL, NULL, NULL, NULLIF(v_row->>'contractNumber',''), (v_result->>'contractStartDate')::timestamp,
        NULL, (v_result->>'rent')::numeric, (v_result->>'deposit')::numeric, (v_result->>'noticePeriodMonths')::integer, NULL,
        NULLIF(v_row->>'externalSystem',''), NULLIF(v_row->>'externalCustomerId',''), NULL, p_actor);
      v_result := jsonb_build_object('status', 'created', 'message', 'Avtal skapat.',
        'contractId', v_domain->'contract'->>'id', 'personId', v_domain->'person'->>'id');
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_error := CASE SQLERRM
      WHEN 'unit_type_not_rentable' THEN 'Objektstypen kan inte hyras ut.'
      WHEN 'unit_rental_review' THEN 'Granska pågående uthyrning före registrering.'
      WHEN 'unit_manual_review' THEN 'Objektets status kräver manuell kontroll.'
      WHEN 'invalid_tenant_email' THEN 'Ogiltig e-postadress.'
      WHEN 'external_system_missing' THEN 'Ange externt system för kund-ID.'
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

CREATE OR REPLACE FUNCTION public.accept_rental_offer(
  p_offer_id text,
  p_person_id text,
  p_start_date timestamp DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL,
  p_request_hash text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_offer public."Offer"%ROWTYPE;
  v_unit_id text;
  v_listing public."Listing"%ROWTYPE;
  v_unit public."Unit"%ROWTYPE;
  v_application public."Application"%ROWTYPE;
  v_contract_id text := gen_random_uuid()::text;
  v_reservation_id text := gen_random_uuid()::text;
  v_contract_number text;
  v_contract_type public."ContractType";
  v_start timestamp;
  v_version_id text := gen_random_uuid()::text;
  v_content jsonb;
  v_hash text;
  v_idempotency record;
  v_response jsonb;
  v_key text := COALESCE(NULLIF(p_idempotency_key,''), gen_random_uuid()::text);
  v_req_hash text := COALESCE(NULLIF(p_request_hash,''), encode(digest(convert_to(p_offer_id || ':' || p_person_id || ':accept', 'UTF8'), 'sha256'), 'hex'));
BEGIN
  IF auth.role() <> 'service_role' AND public.current_app_person_id() IS DISTINCT FROM p_person_id THEN
    RAISE EXCEPTION 'person_mismatch' USING ERRCODE = '42501';
  END IF;

  SELECT l."unitId" INTO v_unit_id
  FROM public."Offer" o JOIN public."Listing" l
    ON l."id" = o."listingId" AND l."organizationId" = o."organizationId"
  WHERE o."id" = p_offer_id AND o."personId" = p_person_id
    AND (auth.role() = 'service_role' OR o."organizationId" = public.current_app_organization_id());
  IF NOT FOUND THEN RAISE EXCEPTION 'offer_not_found' USING ERRCODE = 'P0002'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rental_offer_unit:' || v_unit_id, 0));

  SELECT * INTO v_offer FROM public."Offer" WHERE "id" = p_offer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'offer_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_offer."personId" <> p_person_id THEN RAISE EXCEPTION 'offer_person_mismatch' USING ERRCODE = '42501'; END IF;
  IF auth.role() <> 'service_role' AND public.current_app_organization_id() IS DISTINCT FROM v_offer."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_idempotency FROM public.claim_idempotent_operation(
    v_offer."organizationId", 'person', p_person_id, 'accept_rental_offer', v_key, v_req_hash, 120
  );
  IF v_idempotency."isReplay" THEN RETURN v_idempotency."responseBody"; END IF;

  IF v_offer."status" <> 'SENT' THEN RAISE EXCEPTION 'offer_not_open' USING ERRCODE = 'P0001'; END IF;
  IF v_offer."expiresAt" <= CURRENT_TIMESTAMP THEN RAISE EXCEPTION 'offer_expired' USING ERRCODE = 'P0001'; END IF;

  SELECT * INTO v_listing FROM public."Listing" WHERE "id" = v_offer."listingId" FOR UPDATE;
  IF NOT FOUND OR v_listing."unitId" IS DISTINCT FROM v_unit_id THEN
    RAISE EXCEPTION 'offer_not_open' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_unit FROM public."Unit" WHERE "id" = v_listing."unitId" AND "organizationId" = v_offer."organizationId" FOR UPDATE;
  IF NOT FOUND OR v_unit."status" IN ('SOLD','RENOVATING','BLOCKED','NOT_RENTABLE','ARCHIVED') THEN
    RAISE EXCEPTION 'unit_not_available' USING ERRCODE = '23P01';
  END IF;
  SELECT * INTO v_application FROM public."Application" WHERE "id" = v_offer."applicationId" FOR UPDATE;

  IF v_listing."category" = 'SALE' THEN
    RAISE EXCEPTION 'unit_type_not_rentable' USING ERRCODE = '22023';
  END IF;
  v_contract_type := public.contract_type_for_unit(v_unit."type");

  IF v_offer."offeredStartDate" IS NULL OR v_offer."offeredRent" IS NULL OR v_offer."offeredNoticePeriodMonths" IS NULL THEN
    RAISE EXCEPTION 'offer_terms_unavailable' USING ERRCODE = 'P0001';
  END IF;
  IF v_offer."offeredStartDate" < GREATEST(v_listing."moveInDate", public.rental_unit_available_from(v_unit))
     OR (p_start_date IS NOT NULL AND p_start_date <> v_offer."offeredStartDate") THEN
    RAISE EXCEPTION 'offer_start_date_conflict' USING ERRCODE = 'P0001';
  END IF;
  v_start := v_offer."offeredStartDate";

  IF EXISTS (
    SELECT 1 FROM public."Reservation"
    WHERE "unitId" = v_unit."id" AND "status" = 'ACTIVE'
  ) THEN RAISE EXCEPTION 'unit_already_reserved' USING ERRCODE = '23P01'; END IF;
  IF EXISTS (
    SELECT 1 FROM public."Contract" c
    WHERE c."unitId" = v_unit."id" AND c."status" IN ('SENT_FOR_SIGNING','PARTIALLY_SIGNED','SIGNED','ACTIVE')
      AND (LEAST(c."endDate"::date, c."confirmedTerminationEndsOn") IS NULL
        OR LEAST(c."endDate"::date, c."confirmedTerminationEndsOn") >= v_start::date)
  ) THEN RAISE EXCEPTION 'unit_has_binding_contract' USING ERRCODE = '23P01'; END IF;

  v_contract_number := public.allocate_contract_number(v_offer."organizationId");
  v_content := jsonb_build_object(
    'contractNumber', v_contract_number,
    'unitId', v_unit."id",
    'rent', v_offer."offeredRent",
    'startDate', v_start,
    'deposit', v_offer."offeredDeposit",
    'noticePeriodMonths', v_offer."offeredNoticePeriodMonths",
    'contractType', v_contract_type,
    'offerId', v_offer."id"
  );
  v_hash := encode(digest(convert_to(v_content::text, 'UTF8'), 'sha256'), 'hex');

  INSERT INTO public."Contract" (
    "id", "organizationId", "unitId", "contractNumber", "type", "status",
    "startDate", "noticePeriodMonths", "rent", "deposit"
  ) VALUES (
    v_contract_id, v_offer."organizationId", v_unit."id", v_contract_number,
    v_contract_type,
    'SENT_FOR_SIGNING', v_start, v_offer."offeredNoticePeriodMonths",
    v_offer."offeredRent", v_offer."offeredDeposit"
  );

  INSERT INTO public."ContractParty" ("contractId", "personId", "role")
  SELECT v_contract_id, am."personId",
    CASE WHEN am."role" = 'MAIN_APPLICANT' THEN 'TENANT'::public."ContractPartyRole" ELSE 'CO_TENANT'::public."ContractPartyRole" END
  FROM public."ApplicationMember" am
  WHERE am."applicationId" = v_application."id"
    AND am."role" IN ('MAIN_APPLICANT','CO_APPLICANT');

  INSERT INTO public."ContractVersion" (
    "id", "contractId", "versionNumber", "content", "documentHash", "createdByUserId"
  ) VALUES (v_version_id, v_contract_id, 1, v_content, v_hash, public.current_app_user_id());

  INSERT INTO public."SigningSession" (
    "organizationId", "contractId", "contractVersionId", "expiresAt"
  ) VALUES (v_offer."organizationId", v_contract_id, v_version_id, CURRENT_TIMESTAMP + INTERVAL '14 days');

  INSERT INTO public."ContractStatusEvent" ("contractId", "toStatus", "comment", "changedByUserId")
  VALUES (v_contract_id, 'SENT_FOR_SIGNING', 'Skapat atomiskt från accepterat erbjudande', public.current_app_user_id());

  INSERT INTO public."Reservation" (
    "id", "organizationId", "unitId", "listingId", "offerId", "contractId", "expiresAt"
  ) VALUES (
    v_reservation_id, v_offer."organizationId", v_unit."id", v_listing."id", v_offer."id", v_contract_id,
    CURRENT_TIMESTAMP + INTERVAL '14 days'
  );

  UPDATE public."Offer"
  SET "status" = 'ACCEPTED', "respondedAt" = CURRENT_TIMESTAMP, "contractId" = v_contract_id,
      "version" = "version" + 1
  WHERE "id" = v_offer."id";

  WITH withdrawn AS (
    UPDATE public."Offer" o
    SET "status" = 'WITHDRAWN', "respondedAt" = CURRENT_TIMESTAMP, "version" = o."version" + 1
    FROM public."Listing" l
    WHERE l."id" = o."listingId" AND l."unitId" = v_unit_id
      AND o."organizationId" = v_offer."organizationId" AND o."id" <> v_offer."id" AND o."status" = 'SENT'
    RETURNING o."applicationId"
  ), reopened AS (
    UPDATE public."Application" a
    SET "status" = 'UNDER_REVIEW', "version" = a."version" + 1
    WHERE a."id" IN (SELECT "applicationId" FROM withdrawn)
      AND a."id" <> v_application."id" AND a."status" = 'OFFER_SENT'
    RETURNING a."id"
  )
  INSERT INTO public."ApplicationStatusEvent" ("applicationId", "fromStatus", "toStatus", "comment")
  SELECT "id", 'OFFER_SENT', 'UNDER_REVIEW', 'Ett annat erbjudande för objektet accepterades' FROM reopened;

  UPDATE public."Application"
  SET "status" = 'CONTRACT_SENT', "version" = "version" + 1
  WHERE "id" = v_application."id";

  INSERT INTO public."ApplicationStatusEvent" ("applicationId", "fromStatus", "toStatus", "comment")
  VALUES (v_application."id", v_application."status", 'CONTRACT_SENT', 'Erbjudande accepterat och avtal skapat');

  UPDATE public."Unit" SET "status" = 'CONTRACT_SENT' WHERE "id" = v_unit."id";

  INSERT INTO public."Notification" ("organizationId", "personId", "eventType", "title", "body")
  VALUES (v_offer."organizationId", p_person_id, 'contract_sent', 'Avtal att signera',
    'Avtal ' || v_contract_number || ' är skickat till dig för signering.');

  PERFORM public.enqueue_outbox_event(
    v_offer."organizationId", 'offer.accepted', 'offer', v_offer."id", p_person_id,
    jsonb_build_object('offerId', v_offer."id", 'contractId', v_contract_id, 'reservationId', v_reservation_id),
    'offer.accepted:' || v_offer."id"
  );
  PERFORM public.write_audit_event(
    v_offer."organizationId", 'offer_accepted', 'offer', v_offer."id",
    jsonb_build_object('status', v_offer."status"),
    jsonb_build_object('status', 'ACCEPTED', 'contractId', v_contract_id, 'reservationId', v_reservation_id,
      'internalTransferPending', v_offer."isInternalTransfer"),
    'person', p_person_id, v_key
  );

  v_response := jsonb_build_object(
    'offerId', v_offer."id", 'status', 'ACCEPTED', 'contractId', v_contract_id,
    'contractNumber', v_contract_number, 'reservationId', v_reservation_id,
    'terminationId', NULL, 'internalTransferPending', v_offer."isInternalTransfer"
  );
  PERFORM public.complete_idempotent_operation(v_idempotency."recordId", 200, v_response);
  RETURN v_response;
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
