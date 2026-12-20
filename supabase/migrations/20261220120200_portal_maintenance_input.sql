BEGIN;

CREATE OR REPLACE FUNCTION public.create_portal_maintenance_request(
  p_organization_id text, p_person_id text, p_operation_id uuid, p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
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

  -- Only new writes are validated. Previously committed receipts remain replayable.
  IF length(regexp_replace(coalesce(p_payload->>'title',''), '^[[:space:]]+|[[:space:]]+$', '', 'g')) < 3
     OR length(regexp_replace(coalesce(p_payload->>'description',''), '^[[:space:]]+|[[:space:]]+$', '', 'g')) < 10
     OR (p_payload->>'discoveredAt')::timestamp::date > (now() AT TIME ZONE 'Europe/Stockholm')::date THEN
    RAISE EXCEPTION 'invalid_maintenance_input' USING ERRCODE = '22023';
  END IF;

  v_receipt := public.create_maintenance_request(
    p_organization_id, p_payload->>'propertyId', p_payload->>'unitId', p_person_id,
    p_payload->>'category', p_payload->>'subcategory', p_payload->>'room',
    p_payload->>'title', p_payload->>'description',
    (p_payload->>'priority')::public."MaintenancePriority",
    (p_payload->>'discoveredAt')::timestamp,
    p_payload->>'contactPhone', p_payload->>'preferredTime',
    NULLIF(p_payload->>'unitId', '') IS NOT NULL AND COALESCE((p_payload->>'masterKeyAllowed')::boolean, false),
    NULLIF(p_payload->>'unitId', '') IS NOT NULL AND COALESCE((p_payload->>'petsInHome')::boolean, false),
    (p_payload->>'isEmergency')::boolean,
    p_payload->>'actorUserId'
  );

  INSERT INTO public."PortalMaintenanceOperation"
    ("organizationId", "personId", "operationId", "payloadHash", "receipt")
  VALUES (p_organization_id, p_person_id, p_operation_id, v_payload_hash, v_receipt);

  RETURN v_receipt;
END
$function$;

REVOKE ALL ON FUNCTION public.create_portal_maintenance_request(text,text,uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_portal_maintenance_request(text,text,uuid,jsonb) TO service_role;

COMMIT;
