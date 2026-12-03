BEGIN;

ALTER TABLE public."UnitMedia" ADD COLUMN "captionVersion" integer NOT NULL DEFAULT 0;

-- Keep edits from an older app instance visible to the version comparison.
CREATE FUNCTION public.bump_listing_media_caption_version()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $function$
BEGIN
  IF NEW.caption IS DISTINCT FROM OLD.caption THEN
    NEW."captionVersion" := OLD."captionVersion" + 1;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.bump_listing_media_caption_version() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bump_listing_media_caption_version() TO service_role;
CREATE TRIGGER unit_media_caption_version
BEFORE UPDATE OF caption ON public."UnitMedia"
FOR EACH ROW EXECUTE FUNCTION public.bump_listing_media_caption_version();

CREATE FUNCTION public.update_listing_media_caption_versioned(
  p_media_id text, p_expected_version integer, p_caption text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_unit_id text;
  v_caption text;
  v_version integer;
BEGIN
  IF p_expected_version IS NULL OR p_expected_version < 0 OR char_length(p_caption)>120 THEN
    RAISE EXCEPTION 'invalid_listing_media_caption' USING ERRCODE='22023';
  END IF;

  -- Lock Unit before its media, as in publication and media removal. Keep the
  -- property scope stable until the compare and write have both completed.
  SELECT u.id INTO v_unit_id FROM public."UnitMedia" m
  JOIN public."Unit" u ON u.id = m."unitId"
  WHERE m.id = p_media_id AND u."organizationId" = public.current_app_organization_id()
    AND public.app_has_property_permission('listings:update', u."propertyId")
  FOR SHARE OF u;
  IF NOT FOUND THEN RETURN NULL; END IF;

  SELECT m.caption, m."captionVersion" INTO v_caption, v_version
  FROM public."UnitMedia" m WHERE m.id = p_media_id AND m."unitId" = v_unit_id
  FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  -- An identical retry can confirm the saved text without a second write.
  IF v_caption IS NOT DISTINCT FROM p_caption THEN
    RETURN jsonb_build_object('status', 'saved', 'caption', v_caption, 'captionVersion', v_version);
  END IF;
  IF v_version <> p_expected_version THEN
    RETURN jsonb_build_object('status', 'conflict', 'caption', v_caption, 'captionVersion', v_version);
  END IF;

  UPDATE public."UnitMedia" SET caption = p_caption WHERE id = p_media_id AND "unitId" = v_unit_id
  RETURNING caption, "captionVersion" INTO v_caption, v_version;
  RETURN jsonb_build_object('status', 'saved', 'caption', v_caption, 'captionVersion', v_version);
END;
$function$;
REVOKE ALL ON FUNCTION public.update_listing_media_caption_versioned(text,integer,text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.update_listing_media_caption_versioned(text,integer,text) TO authenticated;

-- Return the caption and its version in the same editor snapshot.
CREATE OR REPLACE FUNCTION public.current_listing_publication_readiness(p_listing_id text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'updatedAt', readiness."updatedAt",
    'blockers', readiness.blockers,
    'visibleFrom', readiness."visibleFrom",
    'moveInDate', readiness."moveInDate",
    'visible', l.status = 'PUBLISHED' AND cardinality(readiness.blockers) = 0 AND readiness."visibleFrom" IS NULL,
    'mediaRevision', public.listing_media_revision(u.id),
    'media', (
      SELECT COALESCE(jsonb_agg(
        jsonb_build_object('id', m.id, 'kind', m.kind, 'url', m.url, 'caption', m.caption, 'captionVersion', m."captionVersion", 'sortOrder', m."sortOrder")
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

COMMIT;
