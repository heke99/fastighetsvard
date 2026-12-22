BEGIN;

CREATE OR REPLACE FUNCTION public.allocate_contract_number(p_org text, p_manual text DEFAULT NULL)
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
    -- An automatic row must not consume a later manual number in
    -- an already prepared, unexpired import (including another batch).
    EXIT WHEN NOT EXISTS (SELECT FROM public."ImportJob" j
      WHERE j."organizationId"=p_org AND j."importType"='tenants'
        AND j.status='RUNNING' AND j."sourceExpiresAt">CURRENT_TIMESTAMP
        AND (j."sourceRows" @> jsonb_build_array(jsonb_build_object('payload',jsonb_build_object('contractNumber',candidate)))
          OR j."sourceRows" @> jsonb_build_array(jsonb_build_object('payload',jsonb_build_object('contractNumber',prefix||seq)))))
    AND NOT EXISTS (SELECT FROM public."Contract" WHERE "organizationId"=p_org
      AND "contractNumber" IN (candidate,prefix||seq));
  END LOOP;
  UPDATE public."Counter" SET "value"=seq WHERE "organizationId"=p_org AND "key"='contract';
  RETURN candidate;
END;
$$;
REVOKE ALL ON FUNCTION public.allocate_contract_number(text,text) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.tenant_import_row_preview(p_organization_id text, p_row jsonb, p_unit_state jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp AS $$
DECLARE
  v_unit_id text;
  v_block text;
  v_status text;
  v_unit_count integer;
  v_start date;
  v_end date;
  v_conflicts text;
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
  IF NULLIF(btrim(p_row->>'unitNumber'),'') IS NULL THEN
    RETURN jsonb_build_object('status','error','message','Objektsnummer saknas. Rätta avtalsraden eller använd kontaktimport.');
  END IF;
  BEGIN
    IF p_row ? 'contractEndDate' THEN
      IF COALESCE(p_row->>'contractEndDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE invalid_datetime_format; END IF;
      v_end := (p_row->>'contractEndDate')::date;
      IF v_end<v_start THEN RAISE invalid_datetime_format; END IF;
    END IF;
  EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
    RETURN jsonb_build_object('status','error','message','Slutdatum måste vara ett giltigt datum från och med avtalsstart.');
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
  IF p_row ? 'deposit' THEN
    IF COALESCE(p_row->>'deposit','') !~ '^[0-9]{1,10}([.][0-9]{1,2})?$' THEN
      RETURN jsonb_build_object('status','error','message','Ogiltig deposition.');
    END IF;
    v_deposit := (p_row->>'deposit')::numeric;
  END IF;
  IF p_row ? 'noticePeriodMonths' THEN
    IF COALESCE(p_row->>'noticePeriodMonths','') !~ '^([0-9]|[12][0-9]|3[0-6])$' THEN
      RETURN jsonb_build_object('status','error','message','Ange 0–36 hela månader.');
    END IF;
    v_notice := (p_row->>'noticePeriodMonths')::integer;
  END IF;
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
    AND (v_end IS NULL OR "startDate"::date<=v_end)
    AND (LEAST("endDate"::date,"confirmedTerminationEndsOn") IS NULL OR LEAST("endDate"::date,"confirmedTerminationEndsOn") >= v_start)) THEN
    RETURN jsonb_build_object('status', 'skipped', 'message', 'Objektet har redan ett aktivt eller bindande avtal.');
  END IF;
  IF public.registration_conflict(p_organization_id,v_unit_id) THEN
    SELECT concat_ws(', ',
      NULLIF(count(*) FILTER (WHERE l.status IN ('PUBLISHED','SCHEDULED','PAUSED')),0)::text || ' annonser',
      NULLIF(sum((SELECT count(*) FROM public."Application" x WHERE x."listingId"=l.id AND x."organizationId"=p_organization_id
        AND x.status IN ('SUBMITTED','RECEIVED','UNDER_REVIEW','NEEDS_SUPPLEMENT','QUALIFIED',
          'VIEWING_OFFERED','VIEWING_BOOKED','OFFER_SENT','ACCEPTED','CONTRACT_SENT'))),0)::text || ' ansökningar',
      NULLIF(sum((SELECT count(*) FROM public."Viewing" x WHERE x."listingId"=l.id AND x."organizationId"=p_organization_id
        AND x."cancelledAt" IS NULL AND x."endsAt">CURRENT_TIMESTAMP)),0)::text || ' visningar',
      NULLIF(sum((SELECT count(*) FROM public."Offer" x WHERE x."listingId"=l.id AND x."organizationId"=p_organization_id
        AND x.status='SENT' AND x."expiresAt">CURRENT_TIMESTAMP)),0)::text || ' aktiva erbjudanden',
      NULLIF((SELECT count(*) FROM public."Reservation" x WHERE x."unitId"=v_unit_id AND x."organizationId"=p_organization_id
        AND x.status='ACTIVE'),0)::text || ' reservationer')
    INTO v_conflicts FROM public."Listing" l WHERE l."unitId"=v_unit_id AND l."organizationId"=p_organization_id;
    RETURN jsonb_build_object('status','error','message','Granska pågående uthyrning före registrering. ' || v_conflicts);
  END IF;
  IF EXISTS (SELECT 1 FROM public."Contract" WHERE "organizationId"=p_organization_id
      AND "contractNumber"=NULLIF(btrim(p_row->>'contractNumber'),'')) THEN
    RETURN jsonb_build_object('status','error','message','Avtalsnumret finns redan.');
  END IF;
  BEGIN
    v_match := public.registration_identity(p_organization_id,p_row->>'email',p_row->>'personalNumber',p_row->>'externalSystem',p_row->>'externalCustomerId');
    IF v_match IS NOT NULL AND (
      lower(trim(v_match->>'firstName')) IS DISTINCT FROM lower(trim(p_row->>'firstName'))
      OR lower(trim(v_match->>'lastName')) IS DISTINCT FROM lower(trim(p_row->>'lastName'))
    ) THEN RAISE EXCEPTION 'tenant_identity_conflict' USING ERRCODE='23514'; END IF;
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT IN ('tenant_identity_conflict','external_customer_reference_conflict') THEN RAISE; END IF;
    RETURN jsonb_build_object('status', 'error', 'message', 'Kundkopplingen kräver manuell granskning. Inga kontaktuppgifter har ändrats.');
  END;
  IF EXISTS (SELECT 1 FROM public."ExternalReference"
      WHERE "organizationId" = p_organization_id AND "entityType" = 'customer'
      AND "externalSystem" = NULLIF(p_row->>'externalSystem','') AND "externalId" = NULLIF(p_row->>'externalCustomerId','')
      AND "personId" IS NOT NULL AND "personId" IS DISTINCT FROM v_match->>'id') THEN
    RETURN jsonb_build_object('status','error','message','Externt kund-ID är redan kopplat till en annan person.');
  END IF;
  v_message := CASE WHEN v_match IS NULL THEN 'OK – ny person skapas.' ELSE 'OK – befintlig person matchad.' END;
  RETURN jsonb_build_object('status', 'created', 'message',
    v_message || format(' Uppsägning %s mån (%s), deposition %s (%s), %s.',
      v_notice, CASE WHEN p_row ? 'noticePeriodMonths' THEN 'fil' ELSE 'objekt' END,
      COALESCE(v_deposit::text || ' kr','ej angiven'), CASE WHEN p_row ? 'deposit' THEN 'fil' ELSE 'objekt' END,
      COALESCE('slutdag ' || v_end::text || ' (fil)','tills vidare')),
    'contractEndDate',v_end,
    'decision',encode(extensions.digest(jsonb_build_array(v_match,v_unit_id,v_status,v_deposit,v_notice,v_end)::text,'sha256'),'hex'),
    'deposit',v_deposit,'noticePeriodMonths',v_notice,'unitId', v_unit_id, 'rent', v_rent, 'contractStartDate', v_start);
END;
$$;
REVOKE ALL ON FUNCTION public.tenant_import_row_preview(text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_import_row_preview(text,jsonb,jsonb) TO service_role;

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
        AND (v_row ? 'deposit' OR deposit IS NOT DISTINCT FROM (v_result->>'deposit')::numeric)
        AND (v_row ? 'noticePeriodMonths' OR COALESCE("noticePeriodMonths",3)=(v_result->>'noticePeriodMonths')::integer) FOR UPDATE;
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
        (v_result->>'contractEndDate')::timestamp, (v_result->>'rent')::numeric, (v_result->>'deposit')::numeric, (v_result->>'noticePeriodMonths')::integer, NULL,
        NULLIF(v_row->>'externalSystem',''), NULLIF(v_row->>'externalCustomerId',''), NULL, p_actor);
      v_result := jsonb_build_object('status', 'created', 'message',
        CASE WHEN NULLIF(v_row->>'email','') IS NOT NULL AND NULLIF(v_domain->'person'->>'email','') IS NULL
          THEN 'Avtal skapat. E-post behöver bekräftas.' ELSE 'Avtal skapat.' END,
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

CREATE OR REPLACE FUNCTION public.upsert_external_customer(p_organization_id text, p_first_name text, p_last_name text, p_email text DEFAULT NULL::text, p_phone text DEFAULT NULL::text, p_is_company boolean DEFAULT false, p_company_name text DEFAULT NULL::text, p_address text DEFAULT NULL::text, p_postal_code text DEFAULT NULL::text, p_city text DEFAULT NULL::text, p_external_system text DEFAULT NULL::text, p_external_customer_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_person_id text;
  v_deduplicated boolean := false;
  v_email text := nullif(lower(trim(p_email)), '');
BEGIN
  PERFORM public.assert_service_role();
  PERFORM pg_advisory_xact_lock(hashtextextended('tenant-import:' || p_organization_id,0));

  IF p_organization_id IS NULL OR nullif(trim(p_first_name), '') IS NULL
     OR nullif(trim(p_last_name), '') IS NULL THEN
    RAISE EXCEPTION 'invalid_customer';
  END IF;

  IF nullif(trim(p_external_system), '') IS NOT NULL
     AND nullif(trim(p_external_customer_id), '') IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(
      jsonb_build_array('external-customer', p_organization_id, trim(p_external_system), trim(p_external_customer_id))::text, 0
    ));
    SELECT er."personId"
      INTO v_person_id
    FROM public."ExternalReference" er
    WHERE er."organizationId" = p_organization_id
      AND er."externalSystem" = trim(p_external_system)
      AND er."entityType" = 'customer'
      AND er."externalId" = trim(p_external_customer_id)
    FOR UPDATE;
  END IF;

  IF v_person_id IS NULL AND v_email IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(
      jsonb_build_array('customer-email', p_organization_id, v_email)::text, 0
    ));
    -- K53: the address may belong to a household. A new customer ID
    -- cannot silently claim a person via email, even with an identical name.
    IF EXISTS (SELECT FROM public."Person" p WHERE p."organizationId"=p_organization_id
      AND lower(btrim(p.email))=v_email AND p."protectedIdentity") THEN
      RAISE EXCEPTION 'customer_not_available' USING ERRCODE='42501';
    END IF;
    IF EXISTS (SELECT FROM public."Person" p WHERE p."organizationId"=p_organization_id
      AND lower(btrim(p.email))=v_email) THEN
      RAISE EXCEPTION 'customer_review_required' USING ERRCODE='PT409';
    END IF;
  END IF;

  IF v_person_id IS NOT NULL THEN
    PERFORM 1 FROM public."Person" WHERE id=v_person_id AND "organizationId"=p_organization_id AND NOT "protectedIdentity" AND "gdprAnonymizedAt" IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'customer_not_available' USING ERRCODE='42501'; END IF;
    IF v_email IS NOT NULL AND EXISTS (SELECT FROM public."Person" p WHERE p.id=v_person_id
      AND p.email IS NOT NULL AND lower(btrim(p.email))<>v_email) THEN
      RAISE EXCEPTION 'customer_review_required' USING ERRCODE='PT409';
    END IF;
  END IF;

  IF v_person_id IS NULL THEN
    v_person_id := gen_random_uuid()::text;
    INSERT INTO public."Person" (
      id, "organizationId", "firstName", "lastName", email, phone,
      "isCompany", "companyName", address, "postalCode", city
    )
    VALUES (
      v_person_id, p_organization_id, trim(p_first_name), trim(p_last_name),
      v_email, nullif(trim(p_phone), ''), coalesce(p_is_company, false),
      nullif(trim(p_company_name), ''), nullif(trim(p_address), ''),
      nullif(trim(p_postal_code), ''), nullif(trim(p_city), '')
    );
  ELSE
    v_deduplicated := true;
  END IF;

  IF nullif(trim(p_external_system), '') IS NOT NULL
     AND nullif(trim(p_external_customer_id), '') IS NOT NULL THEN
    INSERT INTO public."ExternalReference" (
      id, "organizationId", "externalSystem", "entityType", "externalId",
      "personId", "syncStatus"
    )
    VALUES (
      gen_random_uuid()::text, p_organization_id, trim(p_external_system), 'customer',
      trim(p_external_customer_id), v_person_id, 'synced'
    )
    ON CONFLICT ("organizationId", "externalSystem", "entityType", "externalId")
    DO UPDATE SET
      "personId" = EXCLUDED."personId",
      "syncStatus" = 'synced',
      "updatedAt" = now()
    WHERE "ExternalReference"."personId" IS NULL
       OR "ExternalReference"."personId" = EXCLUDED."personId";
    IF NOT FOUND THEN RAISE EXCEPTION 'external_customer_reference_conflict'; END IF;
  END IF;

  RETURN jsonb_build_object(
    'personId', v_person_id,
    'deduplicated', v_deduplicated
  );
END;
$function$;
NOTIFY pgrst, 'reload schema';
COMMIT;
