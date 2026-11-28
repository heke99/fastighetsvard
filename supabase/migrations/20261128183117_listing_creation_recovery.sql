BEGIN;

-- Creation and its receipt share a transaction. Retrying a lost response uses
-- the existing idempotency protocol and the existing audited catalog command.
CREATE FUNCTION public.create_admin_listing_once(
  p_organization_id text, p_actor_user_id text, p_operation_id text,
  p_unit_id text, p_slug text, p_values jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, extensions, pg_temp
AS $function$
DECLARE
  v_claim record;
  v_rent numeric;
  v_price numeric;
  v_available_from timestamp;
  v_values jsonb;
  v_created jsonb;
BEGIN
  PERFORM public.assert_service_role();
  IF p_operation_id IS NULL OR p_operation_id !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    OR jsonb_typeof(p_values) IS DISTINCT FROM 'object' OR nullif(p_slug, '') IS NULL
  THEN RAISE EXCEPTION 'invalid_listing_creation' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public."User" WHERE id=p_actor_user_id
    AND "organizationId"=p_organization_id AND "isActive") THEN
    RAISE EXCEPTION 'catalog_actor_inactive' USING ERRCODE='42501';
  END IF;

  -- The candidate slug and current Unit defaults are derived values. They must
  -- not turn a replay into a changed request after another catalog edit.
  SELECT * INTO v_claim FROM public.claim_idempotent_operation(
    p_organization_id, 'user', p_actor_user_id, 'admin_listing_create', p_operation_id,
    encode(digest(convert_to(jsonb_build_array(p_unit_id,p_values)::text,'UTF8'),'sha256'),'hex'),120);
  IF v_claim."isReplay" THEN RETURN v_claim."responseBody"; END IF;

  SELECT rent, price, "availableFrom" INTO v_rent, v_price, v_available_from
    FROM public."Unit" WHERE id=p_unit_id AND "organizationId"=p_organization_id FOR KEY SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'catalog_unit_not_found' USING ERRCODE='P0002'; END IF;
  v_values := p_values || jsonb_build_object(
    'unitId',p_unit_id,'slug',p_slug,
    'rent',COALESCE(NULLIF(p_values->'rent','null'::jsonb),to_jsonb(v_rent)),
    'price',COALESCE(NULLIF(p_values->'price','null'::jsonb),to_jsonb(v_price)),
    'moveInDate',COALESCE(NULLIF(p_values->'moveInDate','null'::jsonb),to_jsonb(v_available_from)));
  v_created := public.create_audited_admin_catalog_record(p_organization_id,p_actor_user_id,'listing',v_values);
  PERFORM public.complete_idempotent_operation(v_claim."recordId",201,v_created);
  RETURN v_created;
END;
$function$;
REVOKE ALL ON FUNCTION public.create_admin_listing_once(text,text,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_admin_listing_once(text,text,text,text,text,jsonb) TO service_role;

COMMIT;
