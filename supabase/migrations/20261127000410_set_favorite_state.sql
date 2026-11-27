-- Repeated favorite requests express and preserve the same desired state.
BEGIN;

CREATE FUNCTION public.set_favorite(p_listing_id text, p_favorite boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_person_id text := public.current_app_person_id();
  v_organization_id text := public.current_app_organization_id();
BEGIN
  IF v_person_id IS NULL OR v_organization_id IS NULL THEN
    RAISE EXCEPTION 'unauthenticated';
  END IF;
  IF p_favorite IS NULL THEN
    RAISE EXCEPTION 'favorite_state_required';
  END IF;
  IF p_favorite THEN
    IF NOT EXISTS (
      SELECT 1 FROM public."Listing" l
      JOIN public.published_listing_catalog c ON c."id" = l."id"
      WHERE l."id" = p_listing_id AND l."organizationId" = v_organization_id
    ) THEN
      RAISE EXCEPTION 'listing_not_found';
    END IF;

    INSERT INTO public."Favorite" ("organizationId", "personId", "listingId")
    VALUES (v_organization_id, v_person_id, p_listing_id)
    ON CONFLICT ("personId", "listingId") DO NOTHING;
  ELSE
    DELETE FROM public."Favorite"
    WHERE "organizationId" = v_organization_id
      AND "personId" = v_person_id AND "listingId" = p_listing_id;
  END IF;
  RETURN p_favorite;
END
$function$;

REVOKE ALL ON FUNCTION public.set_favorite(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_favorite(text, boolean) TO authenticated;

COMMIT;
