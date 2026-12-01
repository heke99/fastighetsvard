BEGIN;

CREATE FUNCTION public.preview_current_staff_message(p_property_id text, p_important boolean, p_page integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp
AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_property text;
  v_ids text[];
  v_recipients jsonb;
  v_total integer;
  v_page integer;
BEGIN
  IF v_org IS NULL OR public.current_app_user_id() IS NULL OR NOT public.app_has_permission('messages:read')
    OR NOT public.app_has_permission('messages:create') THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501'; END IF;
  IF p_important IS NULL OR p_page IS NULL OR p_page NOT BETWEEN 1 AND 42949672 THEN RAISE EXCEPTION 'invalid_staff_message' USING ERRCODE='22023'; END IF;
  SELECT name INTO v_property FROM public."Property" WHERE id = p_property_id AND "organizationId" = v_org;
  IF NOT FOUND THEN RAISE EXCEPTION 'property_not_available' USING ERRCODE='P0002'; END IF;
  WITH audience AS MATERIALIZED (
    SELECT * FROM public.staff_message_recipients(p_property_id, p_important)
  ), totals AS (
    SELECT coalesce(array_agg("personId" ORDER BY "personId"), ARRAY[]::text[]) AS ids,
      LEAST(p_page, GREATEST(1, (count(*) + 49) / 50))::integer AS page FROM audience
  ) SELECT totals.ids, totals.page,
    coalesce((SELECT jsonb_agg(jsonb_build_object('name', page_row.name, 'activeAccount', page_row."activeAccount")
      ORDER BY page_row.name, page_row."personId") FROM (
        SELECT * FROM audience ORDER BY name, "personId" OFFSET (totals.page - 1) * 50 LIMIT 50
      ) page_row), '[]'::jsonb)
    INTO v_ids, v_page, v_recipients FROM totals;
  SELECT count(*) INTO v_total FROM public.staff_message_recipients(p_property_id, true);
  RETURN jsonb_build_object('propertyName', v_property, 'recipientCount', cardinality(v_ids),
    'excludedByPreference', v_total - cardinality(v_ids), 'recipients', v_recipients, 'recipientPage', v_page,
    'snapshot', encode(digest(convert_to(jsonb_build_array(p_property_id, p_important, v_ids)::text, 'UTF8'), 'sha256'), 'hex'));
END;
$function$;
REVOKE ALL ON FUNCTION public.preview_current_staff_message(text,boolean,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.preview_current_staff_message(text,boolean,integer) TO authenticated;

COMMIT;
