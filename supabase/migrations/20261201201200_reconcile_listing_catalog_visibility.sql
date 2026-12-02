BEGIN;

CREATE FUNCTION public.reconcile_listing_catalog_visibility(p_organization_id text, p_listing_ids text[])
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  PERFORM public.assert_service_role();
  IF NULLIF(p_organization_id, '') IS NULL OR COALESCE(cardinality(p_listing_ids), 0) NOT BETWEEN 1 AND 100
    OR EXISTS (SELECT 1 FROM unnest(p_listing_ids) AS requested(id) WHERE requested.id IS NULL OR length(requested.id) NOT BETWEEN 1 AND 128) THEN
    RAISE EXCEPTION 'invalid_listing_visibility_request' USING ERRCODE = '22023';
  END IF;

  RETURN (
    SELECT jsonb_build_object(
      'checkedAt', CURRENT_TIMESTAMP,
      'listings', jsonb_agg(jsonb_build_object(
        'id', requested.id,
        'exists', l.id IS NOT NULL,
        'isPublic', visible.id IS NOT NULL,
        'visibleFrom', CASE WHEN l.status = 'PUBLISHED' AND cardinality(readiness.blockers) = 0 THEN readiness."visibleFrom" END
      ) ORDER BY requested.position)
    )
    FROM unnest(p_listing_ids) WITH ORDINALITY AS requested(id, position)
    LEFT JOIN public."Listing" l ON l.id = requested.id AND l."organizationId" = p_organization_id
    LEFT JOIN public.listing_publication_readiness readiness ON readiness.id = l.id
    LEFT JOIN public.published_listing_catalog visible ON visible.id = l.id
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.reconcile_listing_catalog_visibility(text,text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_listing_catalog_visibility(text,text[]) TO service_role;

COMMIT;
