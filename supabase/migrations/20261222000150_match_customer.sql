BEGIN;
-- K62/K91: only server-side, organization-scoped lists. Keep the public API's
-- existing search projection unchanged. Never expose a protected reference.
CREATE FUNCTION public.customer_search(p public."Person")
RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT CASE WHEN NOT p."protectedIdentity" THEN concat_ws(' ',
    p.id,p."firstName",p."lastName",p.email,p.phone,
    (SELECT string_agg(r."externalId",' ' ORDER BY r.id) FROM public."ExternalReference" r
      WHERE r."organizationId"=p."organizationId" AND r."personId"=p.id AND r."entityType"='customer')
  ) END;
$$;
REVOKE ALL ON FUNCTION public.customer_search(public."Person") FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_search(public."Person") TO service_role;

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
    PERFORM 1 FROM public."Person" WHERE id=v_person_id AND "organizationId"=p_organization_id AND NOT "protectedIdentity" FOR UPDATE;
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
