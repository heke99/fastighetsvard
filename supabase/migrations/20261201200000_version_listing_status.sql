BEGIN;

CREATE FUNCTION public.change_listing_status_versioned(
  p_listing_id text,
  p_expected_status public."ListingStatus",
  p_to_status public."ListingStatus",
  p_expected_updated_at timestamp without time zone
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_updated_at timestamp without time zone;
BEGIN
  SELECT l."updatedAt" INTO v_updated_at
  FROM public."Listing" l
  JOIN public."Unit" u ON u.id = l."unitId" AND u."organizationId" = l."organizationId"
  WHERE l.id = p_listing_id
    AND l."organizationId" = public.current_app_organization_id()
    AND public.app_has_property_permission('listings:update', u."propertyId")
  FOR UPDATE OF l;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'listing_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = 'PT409';
  END IF;

  RETURN public.change_listing_status(p_listing_id, p_expected_status, p_to_status);
END;
$function$;

REVOKE ALL ON FUNCTION public.change_listing_status_versioned(text, public."ListingStatus", public."ListingStatus", timestamp) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_listing_status_versioned(text, public."ListingStatus", public."ListingStatus", timestamp) TO authenticated;

COMMIT;
