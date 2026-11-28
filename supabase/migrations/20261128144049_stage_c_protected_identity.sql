-- FAD-143: protect identity in ordinary reports and external customer/tenant APIs.
BEGIN;
CREATE OR REPLACE VIEW public.admin_unit_report_export WITH (security_invoker=true) AS
SELECT u.id,
    u."organizationId",
    u."unitNumber",
    u.type,
    u.address,
    u.city,
    u.status,
    u.rent,
    p.name AS "propertyName",
    contract."contractNumber",
    tenant."firstName",
    tenant."lastName"
   FROM ((("Unit" u
     LEFT JOIN "Property" p ON (((p.id = u."propertyId") AND (p."organizationId" = u."organizationId"))))
     LEFT JOIN LATERAL ( SELECT c.id,
            c."contractNumber"
           FROM "Contract" c
          WHERE ((c."unitId" = u.id) AND (c."organizationId" = u."organizationId") AND (c.status = 'ACTIVE'::"ContractStatus"))
          ORDER BY c."startDate" DESC, c.id
         LIMIT 1) contract ON (true))
     LEFT JOIN LATERAL ( SELECT CASE WHEN person."protectedIdentity" THEN 'Skyddad'::text ELSE person."firstName" END AS "firstName",
            CASE WHEN person."protectedIdentity" THEN 'person'::text ELSE person."lastName" END AS "lastName"
           FROM ("ContractParty" party
             JOIN "Person" person ON (((person.id = party."personId") AND (person."organizationId" = u."organizationId"))))
          WHERE ((party."contractId" = contract.id) AND (party.role = 'TENANT'::"ContractPartyRole"))
          ORDER BY party.id
         LIMIT 1) tenant ON (true));
REVOKE ALL ON public.admin_unit_report_export FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.admin_unit_report_export TO service_role;
CREATE OR REPLACE VIEW public.api_customer_catalog WITH (security_invoker=true, security_barrier=true) AS
SELECT id,
    "organizationId",
    "firstName",
    "lastName",
    email,
    phone,
    "isCompany",
    "companyName",
    address,
    "postalCode",
    city,
    country,
    "protectedIdentity",
    "createdAt",
    "updatedAt",
    lower(concat_ws(' '::text, "firstName", "lastName", email)) AS "searchText"
   FROM "Person" p WHERE NOT p."protectedIdentity";
REVOKE ALL ON public.api_customer_catalog FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.api_customer_catalog TO service_role;
CREATE OR REPLACE VIEW public.api_tenant_catalog WITH (security_invoker=true) AS
SELECT id,
    "organizationId",
    "firstName",
    "lastName",
    email,
    phone,
    "isCompany",
    "companyName",
    address,
    "postalCode",
    city,
    country,
    "createdAt",
    "updatedAt",
    (EXISTS ( SELECT 1
           FROM ("ContractParty" cp
             JOIN "Contract" c ON ((c.id = cp."contractId")))
          WHERE ((cp."personId" = p.id) AND (cp.role = ANY (ARRAY['TENANT'::"ContractPartyRole", 'CO_TENANT'::"ContractPartyRole"])) AND (c."organizationId" = p."organizationId") AND (c.status = 'ACTIVE'::"ContractStatus") AND ((c."startDate")::date <= ((now() AT TIME ZONE 'Europe/Stockholm'::text))::date) AND ((c."endDate" IS NULL) OR ((c."endDate")::date >= ((now() AT TIME ZONE 'Europe/Stockholm'::text))::date))))) AS "hasActiveContract"
   FROM "Person" p
  WHERE NOT p."protectedIdentity" AND (((EXISTS ( SELECT 1
           FROM "PersonRole" pr
          WHERE ((pr."personId" = p.id) AND (pr.role = 'TENANT'::"PersonRoleType")))) OR (EXISTS ( SELECT 1
           FROM ("ContractParty" cp
             JOIN "Contract" c ON ((c.id = cp."contractId")))
          WHERE ((cp."personId" = p.id) AND (cp.role = ANY (ARRAY['TENANT'::"ContractPartyRole", 'CO_TENANT'::"ContractPartyRole"])) AND (c."organizationId" = p."organizationId"))))));
REVOKE ALL ON public.api_tenant_catalog FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.api_tenant_catalog TO service_role;
CREATE OR REPLACE FUNCTION public.upsert_external_customer(p_organization_id text, p_first_name text, p_last_name text, p_email text DEFAULT NULL::text, p_phone text DEFAULT NULL::text, p_is_company boolean DEFAULT false, p_company_name text DEFAULT NULL::text, p_address text DEFAULT NULL::text, p_postal_code text DEFAULT NULL::text, p_city text DEFAULT NULL::text, p_external_system text DEFAULT NULL::text, p_external_customer_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_person_id text;
  v_deduplicated boolean := false;
  v_email text := nullif(lower(trim(p_email)), '');
BEGIN
  PERFORM public.assert_service_role();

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
    SELECT p.id
      INTO v_person_id
    FROM public."Person" p
    WHERE p."organizationId" = p_organization_id
      AND lower(p.email) = v_email
    ORDER BY p."createdAt", p.id
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_person_id IS NOT NULL THEN
    PERFORM 1 FROM public."Person" WHERE id=v_person_id AND "organizationId"=p_organization_id AND NOT "protectedIdentity" FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'customer_not_available' USING ERRCODE='42501'; END IF;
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
COMMIT;
