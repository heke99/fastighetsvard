BEGIN;

CREATE FUNCTION public.review_staff_role_change(
  p_organization_id text, p_actor_user_id text, p_user_id text, p_role_id text,
  p_remove_property_assignments text[], p_reviewed_version text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp
AS $function$
DECLARE
  v_target public."User"%ROWTYPE;
  v_role public."Role"%ROWTYPE;
  v_removed text[];
  v_before jsonb;
  v_after jsonb;
  v_version text;
  v_claim record;
BEGIN
  PERFORM public.assert_service_role();
  PERFORM 1 FROM public."Organization" WHERE id = p_organization_id FOR UPDATE;
  IF NOT FOUND OR p_actor_user_id = p_user_id OR NOT EXISTS (
    SELECT 1 FROM public."User" u
    JOIN public."UserRole" ur ON ur."userId" = u.id AND ur."propertyId" IS NULL
    JOIN public."Role" r ON r.id = ur."roleId" AND r.slug = 'superadmin'
      AND r."isSystem" AND r."organizationId" IS NULL
    WHERE u.id = p_actor_user_id AND u."isActive" AND u."organizationId" = p_organization_id
  ) THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501'; END IF;

  SELECT * INTO v_target FROM public."User"
  WHERE id = p_user_id AND "organizationId" = p_organization_id AND "supplierId" IS NULL
    AND "staffDeactivatedAt" IS NULL
    AND EXISTS (
      SELECT 1 FROM public."UserRole" ur JOIN public."Role" r ON r.id = ur."roleId"
      WHERE ur."userId" = p_user_id AND ur."propertyId" IS NULL AND r.slug <> 'contractor'
        AND (r."organizationId" IS NULL OR r."organizationId" = p_organization_id)
    )
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'staff_account_not_found' USING ERRCODE = 'P0002'; END IF;

  SELECT * INTO v_role FROM public."Role"
  WHERE id = p_role_id AND slug <> 'contractor'
    AND ("organizationId" IS NULL OR "organizationId" = p_organization_id)
    AND (slug <> 'superadmin' OR ("isSystem" AND "organizationId" IS NULL))
  FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'staff_role_not_found' USING ERRCODE = 'P0002'; END IF;

  SELECT coalesce(array_agg(DISTINCT id ORDER BY id), ARRAY[]::text[]) INTO v_removed
  FROM unnest(p_remove_property_assignments) AS selected(id);
  IF cardinality(v_removed) > 100 OR (p_reviewed_version IS NOT NULL AND p_reviewed_version !~ '^[a-f0-9]{64}$') THEN
    RAISE EXCEPTION 'invalid_staff_role_review' USING ERRCODE = '22023';
  END IF;
  IF p_reviewed_version IS NOT NULL THEN
    SELECT * INTO v_claim FROM public.claim_idempotent_operation(p_organization_id, 'user', p_actor_user_id,
      'staff_role_reassignment', p_reviewed_version, encode(digest(convert_to(
        jsonb_build_array(p_user_id, p_role_id, v_removed)::text, 'UTF8'), 'sha256'), 'hex'));
    IF v_claim."isReplay" THEN RETURN v_claim."responseBody"; END IF;
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(v_removed) AS selected(id)
    WHERE NOT EXISTS (
      SELECT 1 FROM public."UserRole" ur
      JOIN public."Property" p ON p.id = ur."propertyId" AND p."organizationId" = p_organization_id
      WHERE ur.id = selected.id AND ur."userId" = p_user_id
    )
  ) THEN RAISE EXCEPTION 'staff_property_assignment_changed' USING ERRCODE = 'PT409'; END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object('assignmentId', ur.id, 'roleId', r.id, 'roleName', r.name,
    'propertyId', p.id, 'propertyName', p.name,
    'permissions', coalesce((SELECT jsonb_agg(rp.permission ORDER BY rp.permission)
      FROM public."RolePermission" rp WHERE rp."roleId" = r.id), '[]'::jsonb))
    ORDER BY ur."propertyId" NULLS FIRST, ur.id), '[]'::jsonb)
  INTO v_before
  FROM public."UserRole" ur
  JOIN public."Role" r ON r.id = ur."roleId" AND (r."organizationId" IS NULL OR r."organizationId" = p_organization_id)
  LEFT JOIN public."Property" p ON p.id = ur."propertyId" AND p."organizationId" = p_organization_id
  WHERE ur."userId" = p_user_id AND (ur."propertyId" IS NULL OR p.id IS NOT NULL);

  SELECT jsonb_build_array(jsonb_build_object('roleId', v_role.id, 'roleName', v_role.name,
    'propertyId', NULL, 'propertyName', NULL,
    'permissions', coalesce((SELECT jsonb_agg(rp.permission ORDER BY rp.permission)
      FROM public."RolePermission" rp WHERE rp."roleId" = v_role.id), '[]'::jsonb)))
    || coalesce(jsonb_agg(a.value ORDER BY a.position), '[]'::jsonb)
  INTO v_after
  FROM jsonb_array_elements(v_before) WITH ORDINALITY a(value, position)
  WHERE a.value->>'propertyId' IS NOT NULL AND NOT (a.value->>'assignmentId' = ANY(v_removed));

  v_version := encode(digest(convert_to(jsonb_build_array(p_organization_id, p_actor_user_id, p_user_id,
    v_target."isActive", v_before, v_after, v_removed)::text, 'UTF8'), 'sha256'), 'hex');
  IF p_reviewed_version IS NULL THEN
    RETURN jsonb_build_object('version', v_version, 'active', v_target."isActive", 'before', v_before, 'after', v_after);
  END IF;
  IF p_reviewed_version IS DISTINCT FROM v_version THEN
    RAISE EXCEPTION 'staff_role_review_changed' USING ERRCODE = 'PT409';
  END IF;

  -- Reuse the existing last-active-superadmin protection and organization-role audit.
  PERFORM public.update_staff_access(p_organization_id, p_actor_user_id, p_user_id, 'reassign', p_role_id);
  IF cardinality(v_removed) > 0 THEN
    DELETE FROM public."UserRole" WHERE "userId" = p_user_id AND "propertyId" IS NOT NULL AND id = ANY(v_removed);
    PERFORM public.write_audit_event(p_organization_id, 'staff_property_roles_removed', 'user', p_user_id,
      jsonb_build_object('removedAssignmentIds', v_removed), jsonb_build_object('removedCount', cardinality(v_removed)),
      'user', p_actor_user_id);
  END IF;
  PERFORM public.complete_idempotent_operation(v_claim."recordId", 200, '{"saved":true}'::jsonb);
  RETURN '{"saved":true}'::jsonb;
END;
$function$;

REVOKE ALL ON FUNCTION public.review_staff_role_change(text,text,text,text,text[],text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_staff_role_change(text,text,text,text,text[],text) TO service_role;

COMMIT;
