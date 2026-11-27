BEGIN;

CREATE TABLE public."PortalMaintenanceOperation" (
  "organizationId" text NOT NULL REFERENCES public."Organization"("id") ON DELETE CASCADE,
  "personId" text NOT NULL REFERENCES public."Person"("id") ON DELETE CASCADE,
  "operationId" uuid NOT NULL,
  "payloadHash" bytea NOT NULL,
  "receipt" jsonb NOT NULL,
  PRIMARY KEY ("organizationId", "personId", "operationId")
);
ALTER TABLE public."PortalMaintenanceOperation" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."PortalMaintenanceOperation" FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.create_portal_maintenance_request(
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

REVOKE ALL ON FUNCTION public.create_portal_maintenance_request(text,text,uuid,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_portal_maintenance_request(text,text,uuid,jsonb)
  TO service_role;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('maintenance-staging', 'maintenance-staging', false, 10485760,
        ARRAY['image/jpeg','image/png','image/webp','application/pdf']);

COMMIT;
