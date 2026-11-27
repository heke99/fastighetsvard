BEGIN;

CREATE FUNCTION public.rental_period_is_current(
  p_start timestamp, p_end timestamp, p_confirmed_end timestamp
) RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = pg_catalog
AS $function$
  SELECT x.today >= p_start::date
    AND (p_end IS NULL OR x.today <= p_end::date)
    AND (p_confirmed_end IS NULL OR x.today <= p_confirmed_end::date)
  FROM (SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date AS today) x
$function$;

REVOKE ALL ON FUNCTION public.rental_period_is_current(timestamp,timestamp,timestamp) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rental_period_is_current(timestamp,timestamp,timestamp) TO service_role;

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

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tenant-import:' || p_organization_id, 0));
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
    UPDATE public."Unit" SET "status" = 'RENTED' WHERE "id" = p_unit_id;
  END IF;

  IF p_external_system IS NOT NULL AND p_external_customer_id IS NOT NULL THEN
    INSERT INTO public."ExternalReference" (
      "organizationId", "externalSystem", "entityType", "externalId", "personId"
    ) VALUES (
      p_organization_id, p_external_system, 'customer', p_external_customer_id, v_person_id
    )
    ON CONFLICT ("organizationId", "externalSystem", "entityType", "externalId")
    DO UPDATE SET "personId" = EXCLUDED."personId", "updatedAt" = CURRENT_TIMESTAMP;
  END IF;
  IF p_external_system IS NOT NULL AND p_external_contract_id IS NOT NULL THEN
    INSERT INTO public."ExternalReference" (
      "organizationId", "externalSystem", "entityType", "externalId", "contractId"
    ) VALUES (
      p_organization_id, p_external_system, 'contract', p_external_contract_id, v_contract_id
    )
    ON CONFLICT ("organizationId", "externalSystem", "entityType", "externalId")
    DO UPDATE SET "contractId" = EXCLUDED."contractId", "updatedAt" = CURRENT_TIMESTAMP;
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

CREATE OR REPLACE FUNCTION public.current_active_tenancy_summary()
RETURNS TABLE ("address" text, "city" text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  SELECT u."address", u."city"
  FROM public."ContractParty" cp
  JOIN public."Contract" c ON c."id" = cp."contractId"
  JOIN public."Unit" u ON u."id" = c."unitId" AND u."organizationId" = c."organizationId"
    LEFT JOIN LATERAL (
      SELECT min(t."effectiveEndDate") AS "endAt"
      FROM public."Termination" t
      WHERE t."contractId" = c."id" AND t."organizationId" = c."organizationId"
        AND t."status" IN ('CONFIRMED', 'INSPECTION_BOOKED', 'COMPLETED')
    ) confirmed_end ON true
  WHERE cp."personId" = public.current_app_person_id()
    AND c."organizationId" = public.current_app_organization_id()
    AND cp."role" IN ('TENANT', 'CO_TENANT')
    AND c."status" = 'ACTIVE'
    AND public.rental_period_is_current(c."startDate", c."endDate", confirmed_end."endAt")
  ORDER BY c."activatedAt" DESC NULLS LAST, c."createdAt" DESC, c."id"
  LIMIT 1
$function$;

CREATE OR REPLACE FUNCTION public.current_person_contract_catalog(
  p_contract_id text DEFAULT NULL,
  p_statuses public."ContractStatus"[] DEFAULT NULL,
  p_roles public."ContractPartyRole"[] DEFAULT NULL
)
RETURNS TABLE ("payload" jsonb)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  SELECT jsonb_build_object(
    'id', c."id",
    'contractNumber', c."contractNumber",
    'type', c."type",
    'status', c."status",
    'startDate', c."startDate",
    'endDate', c."endDate",
    'noticePeriodMonths', c."noticePeriodMonths",
    'rent', c."rent",
    'deposit', c."deposit",
    'invoiceReference', c."invoiceReference",
    'terminationEffectiveDate', c."terminationEffectiveDate",
    'activatedAt', c."activatedAt",
    'createdAt', c."createdAt",
    'isCurrentTenancy', c."status" = 'ACTIVE' AND
      public.rental_period_is_current(c."startDate", c."endDate", confirmed_end."endAt"),
    'unit', jsonb_build_object(
      'id', u."id",
      'propertyId', u."propertyId",
      'unitNumber', u."unitNumber",
      'address', u."address",
      'postalCode', u."postalCode",
      'city', u."city",
      'rooms', u."rooms",
      'livingArea', u."livingArea",
      'property', jsonb_build_object('id', p."id", 'name', p."name")
    ),
    'parties', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', cp."id",
          'personId', cp."personId",
          'role', cp."role",
          'signedAt', cp."signedAt",
          'signatureMethod', cp."signatureMethod",
          'person', jsonb_build_object(
            'firstName', person."firstName",
            'lastName', person."lastName"
          )
        )
        ORDER BY cp."createdAt", cp."id"
      )
      FROM public."ContractParty" cp
      JOIN public."Person" person ON person."id" = cp."personId"
      WHERE cp."contractId" = c."id"
    ), '[]'::jsonb),
    'documents', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', d."id",
          'title', d."title",
          'type', d."type",
          'version', d."version",
          'signStatus', d."signStatus"
        )
        ORDER BY d."createdAt" DESC, d."id"
      )
      FROM public."Document" d
      WHERE d."contractId" = c."id" AND d."archivedAt" IS NULL
    ), '[]'::jsonb),
    'terminations', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', t."id",
          'status', t."status",
          'requestedAt', t."requestedAt",
          'effectiveEndDate', t."effectiveEndDate",
          'isInternalTransfer', t."isInternalTransfer"
        )
        ORDER BY t."requestedAt" DESC, t."id"
      )
      FROM public."Termination" t
      WHERE t."contractId" = c."id" AND t."status" <> 'CANCELLED'
    ), '[]'::jsonb)
  )
  FROM public."Contract" c
  JOIN public."Unit" u ON u."id" = c."unitId"
  JOIN public."Property" p ON p."id" = u."propertyId"
    LEFT JOIN LATERAL (
      SELECT min(t."effectiveEndDate") AS "endAt"
      FROM public."Termination" t
      WHERE t."contractId" = c."id" AND t."organizationId" = c."organizationId"
        AND t."status" IN ('CONFIRMED', 'INSPECTION_BOOKED', 'COMPLETED')
    ) confirmed_end ON true
  WHERE c."organizationId" = public.current_app_organization_id()
    AND (p_contract_id IS NULL OR c."id" = p_contract_id)
    AND (p_statuses IS NULL OR c."status" = ANY(p_statuses))
    AND EXISTS (
      SELECT 1
      FROM public."ContractParty" mine
      WHERE mine."contractId" = c."id"
        AND mine."personId" = public.current_app_person_id()
        AND (p_roles IS NULL OR mine."role" = ANY(p_roles))
    )
  ORDER BY c."createdAt" DESC, c."id"
$function$;

CREATE OR REPLACE FUNCTION public.create_portal_maintenance_request(
  p_organization_id text, p_person_id text, p_operation_id uuid, p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_existing public."PortalMaintenanceOperation"%ROWTYPE;
  v_receipt jsonb;
  v_payload_hash bytea := sha256(convert_to(p_payload::text, 'UTF8'));
BEGIN
  IF NULLIF(p_payload->>'propertyId', '') IS NULL THEN
    RAISE EXCEPTION 'maintenance_property_not_found';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array(
    p_organization_id, p_person_id, p_operation_id
  )::text, 0));
  SELECT * INTO v_existing FROM public."PortalMaintenanceOperation"
  WHERE "organizationId" = p_organization_id AND "personId" = p_person_id
    AND "operationId" = p_operation_id;

  IF FOUND THEN
    IF v_existing."payloadHash" IS DISTINCT FROM v_payload_hash THEN
      RAISE EXCEPTION 'maintenance_operation_conflict';
    END IF;
    RETURN v_existing."receipt" || '{"replayed":true}'::jsonb;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public."Contract" c
    JOIN public."ContractParty" cp ON cp."contractId" = c."id"
    JOIN public."Unit" u ON u."id" = c."unitId" AND u."organizationId" = c."organizationId"
    LEFT JOIN LATERAL (
      SELECT min(t."effectiveEndDate") AS "endAt"
      FROM public."Termination" t
      WHERE t."contractId" = c."id" AND t."organizationId" = c."organizationId"
        AND t."status" IN ('CONFIRMED', 'INSPECTION_BOOKED', 'COMPLETED')
    ) confirmed_end ON true
    WHERE c."organizationId" = p_organization_id AND cp."personId" = p_person_id
      AND cp."role" IN ('TENANT', 'CO_TENANT') AND c."status" = 'ACTIVE'
      AND u."propertyId" = p_payload->>'propertyId'
      AND (NULLIF(p_payload->>'unitId', '') IS NULL OR u."id" = p_payload->>'unitId')
      AND public.rental_period_is_current(c."startDate", c."endDate", confirmed_end."endAt")
  ) THEN RAISE EXCEPTION 'maintenance_no_current_tenancy' USING ERRCODE = '42501'; END IF;

  v_receipt := public.create_maintenance_request(
    p_organization_id, p_payload->>'propertyId', p_payload->>'unitId', p_person_id,
    p_payload->>'category', p_payload->>'subcategory', p_payload->>'room',
    p_payload->>'title', p_payload->>'description',
    (p_payload->>'priority')::public."MaintenancePriority",
    (p_payload->>'discoveredAt')::timestamp,
    p_payload->>'contactPhone', p_payload->>'preferredTime',
    (p_payload->>'masterKeyAllowed')::boolean,
    (p_payload->>'petsInHome')::boolean,
    (p_payload->>'isEmergency')::boolean,
    p_payload->>'actorUserId'
  );

  INSERT INTO public."PortalMaintenanceOperation"
    ("organizationId", "personId", "operationId", "payloadHash", "receipt")
  VALUES (p_organization_id, p_person_id, p_operation_id, v_payload_hash, v_receipt);

  RETURN v_receipt;
END
$function$;

COMMIT;
