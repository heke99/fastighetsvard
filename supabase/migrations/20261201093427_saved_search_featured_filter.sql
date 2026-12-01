BEGIN;

-- Allow the existing public featured filter in the canonical atomic edit.
-- Preserve actor/organization ownership, locking, optimistic version, audit and grants.
CREATE OR REPLACE FUNCTION public.update_my_saved_search(
  p_id text, p_next_id text, p_name text, p_criteria jsonb, p_expected_updated_at timestamp
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
  v_person_id text := public.current_app_person_id();
  v_org_id text := public.current_app_organization_id();
  v_user_id text := public.current_app_user_id();
  v_search public."SavedSearch"%ROWTYPE;
  v_updated_at timestamp;
BEGIN
  IF v_person_id IS NULL OR v_org_id IS NULL OR v_user_id IS NULL THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF p_id IS NULL OR length(p_id) NOT BETWEEN 1 AND 128 OR p_next_id IS NULL OR p_next_id !~ '^[a-f0-9]{64}$'
    OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 120
    OR jsonb_typeof(p_criteria) IS DISTINCT FROM 'object' OR p_expected_updated_at IS NULL
    OR p_criteria->>'basePath' IS NULL OR p_criteria->>'basePath' NOT IN ('/lediga-bostader','/lokaler','/till-salu','/parkering','/lediga-objekt')
    OR EXISTS (SELECT 1 FROM jsonb_each(p_criteria) e WHERE jsonb_typeof(e.value) <> 'string' OR length(e.value #>> '{}') > 200
      OR e.key NOT IN ('basePath','q','city','area','rentMin','rentMax','priceMin','priceMax','areaMin','rooms','floorMin','moveIn','elevator','accessible','parking','storage','shortTerm','balcony','patio','furnished','pets','student','senior','featured','sort')
      OR (e.key = 'featured' AND e.value #>> '{}' <> '1'))
  THEN RAISE EXCEPTION 'invalid_saved_search' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_search FROM public."SavedSearch" WHERE id = p_id
    AND "personId" = v_person_id AND "organizationId" = v_org_id FOR UPDATE;
  IF NOT FOUND THEN
    -- A lost successful response can be retried using the same intent.
    SELECT "updatedAt" INTO v_updated_at FROM public."SavedSearch" WHERE id = p_next_id
      AND "personId" = v_person_id AND "organizationId" = v_org_id
      AND name = btrim(p_name) AND criteria = p_criteria;
    IF FOUND THEN RETURN jsonb_build_object('id', p_next_id, 'updatedAt', v_updated_at); END IF;
    RAISE EXCEPTION 'saved_search_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_search.name = btrim(p_name) AND v_search.criteria = p_criteria AND v_search.id = p_next_id THEN
    RETURN jsonb_build_object('id', v_search.id, 'updatedAt', v_search."updatedAt");
  END IF;
  IF v_search."updatedAt" IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'saved_search_changed' USING ERRCODE = 'PT409';
  END IF;
  IF p_next_id <> p_id AND EXISTS (SELECT 1 FROM public."SavedSearch" WHERE id = p_next_id) THEN
    RAISE EXCEPTION 'saved_search_already_exists' USING ERRCODE = 'PT409';
  END IF;
  UPDATE public."SavedSearch" SET id = p_next_id, name = btrim(p_name), criteria = p_criteria
    WHERE id = p_id RETURNING "updatedAt" INTO v_updated_at;
  INSERT INTO public."AuditEvent" ("organizationId", "userId", "actorType", "actorId", action, "entityType", "entityId", "before", "after")
    VALUES (v_org_id, v_user_id, 'person', v_person_id, 'saved_search_updated', 'saved_search', p_next_id,
      jsonb_build_object('name', v_search.name, 'criteria', v_search.criteria), jsonb_build_object('name', btrim(p_name), 'criteria', p_criteria));
  RETURN jsonb_build_object('id', p_next_id, 'updatedAt', v_updated_at);
END;
$function$;
REVOKE ALL ON FUNCTION public.update_my_saved_search(text,text,text,jsonb,timestamp) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_saved_search(text,text,text,jsonb,timestamp) TO authenticated;

COMMIT;
