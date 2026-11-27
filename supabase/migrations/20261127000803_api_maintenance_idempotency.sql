BEGIN;

CREATE FUNCTION public.create_api_maintenance_request(
  p_organization_id text, p_api_key_id text, p_idempotency_key text, p_request_hash text, p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  claim record;
  receipt jsonb;
BEGIN
  PERFORM public.assert_service_role();
  SELECT * INTO claim FROM public.claim_idempotent_operation(
    p_organization_id, 'api_key', p_api_key_id, 'api-maintenance-create',
    p_idempotency_key, p_request_hash, 120
  );
  IF claim."isReplay" THEN
    RETURN claim."responseBody" || '{"replayed":true}'::jsonb;
  END IF;

  receipt := public.create_maintenance_request(
    p_organization_id, p_payload->>'propertyId', p_payload->>'unitId', NULL,
    p_payload->>'category', NULL, NULL, p_payload->>'title', p_payload->>'description',
    COALESCE((p_payload->>'priority')::public."MaintenancePriority", 'NORMAL'),
    NULL, NULL, NULL, false, false, COALESCE((p_payload->>'isEmergency')::boolean, false), NULL
  );
  PERFORM public.complete_idempotent_operation(claim."recordId", 201, receipt);
  RETURN receipt;
END
$function$;

REVOKE ALL ON FUNCTION public.create_api_maintenance_request(text,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_api_maintenance_request(text,text,text,text,jsonb) TO service_role;

COMMIT;
