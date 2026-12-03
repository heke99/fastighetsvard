BEGIN;

CREATE FUNCTION public.listing_media_revision(p_unit_id text)
RETURNS text
LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT encode(sha256(convert_to(COALESCE(jsonb_agg(
    jsonb_build_array(m.id, m.kind, m.url, m.caption, m."sortOrder", m."storageKey")
    ORDER BY m."sortOrder", m."createdAt", m.id
  ), '[]'::jsonb)::text, 'UTF8')), 'hex')
  FROM public."UnitMedia" m WHERE m."unitId" = p_unit_id;
$$;
REVOKE ALL ON FUNCTION public.listing_media_revision(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.listing_media_revision(text) TO service_role;

CREATE OR REPLACE FUNCTION public.current_listing_publication_readiness(p_listing_id text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'updatedAt', readiness."updatedAt",
    'blockers', readiness.blockers,
    'visibleFrom', readiness."visibleFrom",
    'visible', l.status = 'PUBLISHED' AND cardinality(readiness.blockers) = 0 AND readiness."visibleFrom" IS NULL,
    'mediaRevision', public.listing_media_revision(u.id),
    'media', (
      SELECT COALESCE(jsonb_agg(
        jsonb_build_object('id', m.id, 'kind', m.kind, 'url', m.url, 'caption', m.caption, 'sortOrder', m."sortOrder")
        ORDER BY m."sortOrder", m."createdAt", m.id
      ), '[]'::jsonb)
      FROM public."UnitMedia" m WHERE m."unitId" = u.id
    )
  )
  FROM public.listing_publication_readiness readiness
  JOIN public."Listing" l ON l.id = readiness.id
  JOIN public."Unit" u ON u.id = l."unitId" AND u."organizationId" = l."organizationId"
  WHERE l.id = p_listing_id
    AND l."organizationId" = public.current_app_organization_id()
    AND (public.app_has_property_permission('listings:update', u."propertyId")
      OR public.app_has_property_permission('listings:read', u."propertyId"));
$$;

CREATE FUNCTION public.change_listing_status_versioned(
  p_listing_id text,
  p_expected_status public."ListingStatus",
  p_to_status public."ListingStatus",
  p_expected_updated_at timestamp without time zone,
  p_expected_media_revision text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_unit_id text;
BEGIN
  IF p_to_status = 'PUBLISHED' THEN
    SELECT l."unitId" INTO v_unit_id
    FROM public."Listing" l
    JOIN public."Unit" u ON u.id = l."unitId" AND u."organizationId" = l."organizationId"
    WHERE l.id = p_listing_id
      AND l."organizationId" = public.current_app_organization_id()
      AND public.app_has_property_permission('listings:update', u."propertyId")
    FOR UPDATE OF l;
    IF NOT FOUND THEN RAISE EXCEPTION 'listing_not_found' USING ERRCODE = 'P0002'; END IF;

    -- Match the publication command's listing-to-unit lock order. Media
    -- additions, deletions and reordering also take the unit lock.
    PERFORM 1 FROM public."Unit" WHERE id = v_unit_id FOR UPDATE;
    -- Caption edits update their media row directly.
    PERFORM 1 FROM public."UnitMedia" WHERE "unitId" = v_unit_id ORDER BY id FOR SHARE;

    IF public.listing_media_revision(v_unit_id) IS DISTINCT FROM p_expected_media_revision THEN
      RAISE EXCEPTION 'listing_media_review_changed' USING ERRCODE = 'PT409';
    END IF;
  END IF;

  RETURN public.change_listing_status_versioned(
    p_listing_id, p_expected_status, p_to_status, p_expected_updated_at
  );
END;
$$;
REVOKE ALL ON FUNCTION public.change_listing_status_versioned(text, public."ListingStatus", public."ListingStatus", timestamp, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.change_listing_status_versioned(text, public."ListingStatus", public."ListingStatus", timestamp, text)
  TO authenticated, service_role;

COMMIT;
