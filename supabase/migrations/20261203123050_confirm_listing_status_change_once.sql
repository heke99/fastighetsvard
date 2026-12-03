BEGIN;

CREATE FUNCTION public.change_listing_status_once(
  p_listing_id text,
  p_expected_status public."ListingStatus",
  p_to_status public."ListingStatus",
  p_expected_updated_at timestamp without time zone,
  p_expected_media_revision text,
  p_operation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_org_id text := public.current_app_organization_id();
  v_user_id text := public.current_app_user_id();
  v_claim record;
  v_response jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR v_org_id IS NULL OR v_user_id IS NULL THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF p_operation_id IS NULL THEN
    RAISE EXCEPTION 'invalid_listing_transition' USING ERRCODE = '22023';
  END IF;

  -- Authorization also applies when retrieving an earlier receipt.
  PERFORM 1
  FROM public."Listing" l
  JOIN public."Unit" u ON u.id = l."unitId" AND u."organizationId" = l."organizationId"
  WHERE l.id = p_listing_id AND l."organizationId" = v_org_id
    AND public.app_has_property_permission('listings:update', u."propertyId")
  FOR UPDATE OF l;
  IF NOT FOUND THEN RAISE EXCEPTION 'listing_not_found' USING ERRCODE = 'P0002'; END IF;

  SELECT * INTO v_claim
  FROM public.claim_idempotent_operation(
    v_org_id, 'user', v_user_id, 'listing.status.change', p_operation_id::text,
    encode(sha256(convert_to(jsonb_build_array(
      p_listing_id, p_expected_status, p_to_status, p_expected_updated_at, p_expected_media_revision
    )::text, 'UTF8')), 'hex'), 120
  );
  IF v_claim."isReplay" THEN RETURN v_claim."responseBody"; END IF;

  v_response := public.change_listing_status_versioned(
    p_listing_id, p_expected_status, p_to_status, p_expected_updated_at, p_expected_media_revision
  );
  PERFORM public.complete_idempotent_operation(v_claim."recordId", 200, v_response);
  RETURN v_response;
END;
$$;
REVOKE ALL ON FUNCTION public.change_listing_status_once(text, public."ListingStatus", public."ListingStatus", timestamp, text, uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.change_listing_status_once(text, public."ListingStatus", public."ListingStatus", timestamp, text, uuid)
  TO authenticated;

COMMIT;
