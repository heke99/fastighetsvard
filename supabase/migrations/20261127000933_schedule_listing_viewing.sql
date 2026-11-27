BEGIN;

CREATE FUNCTION public.schedule_listing_viewing(
  p_listing_id text, p_kind public."ViewingKind", p_starts_at timestamp,
  p_ends_at timestamp, p_capacity integer, p_location text
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_listing public."Listing"%ROWTYPE;
  v_property_id text;
  v_viewing_id text;
BEGIN
  SELECT * INTO v_listing FROM public."Listing" WHERE id = p_listing_id
    AND "organizationId" = public.current_app_organization_id() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'listing_not_found'; END IF;
  SELECT "propertyId" INTO v_property_id FROM public."Unit"
  WHERE id = v_listing."unitId" AND "organizationId" = v_listing."organizationId";
  IF v_property_id IS NULL OR NOT public.app_has_property_permission('listings:update', v_property_id) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF v_listing.status NOT IN ('DRAFT','SCHEDULED','PUBLISHED') THEN RAISE EXCEPTION 'listing_not_schedulable'; END IF;
  IF p_starts_at IS NULL OR p_ends_at IS NULL OR p_starts_at <= CURRENT_TIMESTAMP
    OR p_ends_at <= p_starts_at OR p_capacity IS NULL OR p_capacity NOT BETWEEN 1 AND 500
    OR p_kind IS NULL OR char_length(p_location) > 200
  THEN RAISE EXCEPTION 'viewing_time_invalid'; END IF;

  SELECT id INTO v_viewing_id FROM public."Viewing"
  WHERE "listingId" = p_listing_id AND "startsAt" = p_starts_at AND "endsAt" = p_ends_at
    AND kind = p_kind AND "maxAttendees" = p_capacity AND location IS NOT DISTINCT FROM NULLIF(trim(p_location), '')
  ORDER BY id LIMIT 1;
  IF FOUND THEN RETURN v_viewing_id; END IF;
  INSERT INTO public."Viewing" ("organizationId","listingId",kind,"startsAt","endsAt","maxAttendees",location)
  VALUES (v_listing."organizationId", p_listing_id, p_kind, p_starts_at, p_ends_at, p_capacity, NULLIF(trim(p_location), ''))
  RETURNING id INTO v_viewing_id;
  PERFORM public.write_audit_event(v_listing."organizationId", 'viewing_scheduled', 'viewing', v_viewing_id,
    NULL, jsonb_build_object('listingId', p_listing_id, 'startsAt', p_starts_at));
  RETURN v_viewing_id;
END
$function$;

REVOKE ALL ON FUNCTION public.schedule_listing_viewing(text,public."ViewingKind",timestamp,timestamp,integer,text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schedule_listing_viewing(text,public."ViewingKind",timestamp,timestamp,integer,text)
  TO authenticated;

COMMIT;
