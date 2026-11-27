BEGIN;

ALTER TABLE public."User" ADD COLUMN "staffDeactivatedAt" timestamptz;

-- Auth reconciliation can activate invitations. An administrative deactivation
-- must survive future confirmation and sign-in events.
CREATE FUNCTION public.preserve_staff_deactivation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $function$
BEGIN
  IF NEW."staffDeactivatedAt" IS NOT NULL THEN
    NEW."isActive" := false;
  END IF;
  RETURN NEW;
END
$function$;

REVOKE ALL ON FUNCTION public.preserve_staff_deactivation() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER preserve_staff_deactivation
BEFORE UPDATE OF "isActive", "staffDeactivatedAt" ON public."User"
FOR EACH ROW EXECUTE FUNCTION public.preserve_staff_deactivation();

CREATE FUNCTION public.update_staff_access(
  p_organization_id text,
  p_actor_user_id text,
  p_user_id text,
  p_operation text,
  p_role_id text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_target public."User"%ROWTYPE;
  v_role public."Role"%ROWTYPE;
  v_before_roles jsonb;
  v_after_roles jsonb;
  v_is_superadmin boolean;
BEGIN
  PERFORM public.assert_service_role();
  IF p_operation IS NULL OR p_operation NOT IN ('deactivate', 'reassign') THEN
    RAISE EXCEPTION 'invalid_staff_access_operation';
  END IF;

  -- Serialize changes to owner access so two administrators cannot each
  -- disable the other's account after reading the same owner count.
  PERFORM 1 FROM public."Organization" WHERE id = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'permission_denied'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public."User" u
    JOIN public."UserRole" ur ON ur."userId" = u.id AND ur."propertyId" IS NULL
    JOIN public."Role" r ON r.id = ur."roleId" AND r.slug = 'superadmin'
      AND r."isSystem" AND r."organizationId" IS NULL
    WHERE u.id = p_actor_user_id AND u."isActive" AND u."organizationId" = p_organization_id
  ) THEN RAISE EXCEPTION 'permission_denied'; END IF;

  SELECT * INTO v_target
  FROM public."User"
  WHERE id = p_user_id AND "organizationId" = p_organization_id AND "supplierId" IS NULL
    AND EXISTS (
      SELECT 1 FROM public."UserRole" ur
      JOIN public."Role" r ON r.id = ur."roleId"
      WHERE ur."userId" = p_user_id AND r.slug <> 'contractor'
        AND (r."organizationId" IS NULL OR r."organizationId" = p_organization_id)
    )
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'staff_account_not_found'; END IF;
  IF v_target."staffDeactivatedAt" IS NOT NULL THEN RAISE EXCEPTION 'staff_account_deactivated'; END IF;

  IF p_operation = 'reassign' THEN
    IF NOT EXISTS (SELECT 1 FROM public."UserRole" WHERE "userId" = p_user_id AND "propertyId" IS NULL) THEN
      RAISE EXCEPTION 'staff_role_not_found';
    END IF;
    SELECT * INTO v_role FROM public."Role"
    WHERE id = p_role_id AND slug <> 'contractor'
      AND ("organizationId" IS NULL OR "organizationId" = p_organization_id)
      AND (slug <> 'superadmin' OR ("isSystem" AND "organizationId" IS NULL))
    FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'staff_role_not_found'; END IF;
  END IF;

  SELECT coalesce(jsonb_agg(r.id ORDER BY r.id), '[]'::jsonb),
    coalesce(bool_or(r.slug = 'superadmin' AND r."isSystem" AND r."organizationId" IS NULL), false)
  INTO v_before_roles, v_is_superadmin
  FROM public."UserRole" ur
  JOIN public."Role" r ON r.id = ur."roleId"
  WHERE ur."userId" = p_user_id AND ur."propertyId" IS NULL;

  IF v_target."isActive" AND v_is_superadmin
     AND (p_operation = 'deactivate' OR v_role.slug <> 'superadmin')
     AND NOT EXISTS (
       SELECT 1 FROM public."User" u
       JOIN public."UserRole" ur ON ur."userId" = u.id AND ur."propertyId" IS NULL
       JOIN public."Role" r ON r.id = ur."roleId" AND r.slug = 'superadmin'
         AND r."isSystem" AND r."organizationId" IS NULL
       WHERE u.id <> p_user_id AND u."isActive" AND u."organizationId" = p_organization_id
     ) THEN RAISE EXCEPTION 'last_active_superadmin'; END IF;

  IF p_operation = 'deactivate' THEN
    UPDATE public."User" SET "staffDeactivatedAt" = now(), "isActive" = false, "updatedAt" = now()
    WHERE id = p_user_id;
    v_after_roles := v_before_roles;
  ELSE
    IF v_before_roles = jsonb_build_array(v_role.id) THEN RETURN; END IF;
    DELETE FROM public."UserRole" WHERE "userId" = p_user_id AND "propertyId" IS NULL;
    INSERT INTO public."UserRole" ("userId", "roleId") VALUES (p_user_id, v_role.id);
    v_after_roles := jsonb_build_array(v_role.id);
  END IF;

  INSERT INTO public."AuditEvent" (
    "organizationId", "userId", "actorType", "actorId", action, "entityType", "entityId", "before", "after"
  ) VALUES (
    p_organization_id, p_actor_user_id, 'user', p_actor_user_id,
    CASE WHEN p_operation = 'deactivate' THEN 'staff_access_deactivated' ELSE 'staff_role_reassigned' END,
    'user', p_user_id,
    jsonb_build_object('active', v_target."isActive", 'organizationRoleIds', v_before_roles, 'deactivated', false),
    jsonb_build_object('active', p_operation <> 'deactivate' AND v_target."isActive",
      'organizationRoleIds', v_after_roles, 'deactivated', p_operation = 'deactivate')
  );
END
$function$;

REVOKE ALL ON FUNCTION public.update_staff_access(text,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_staff_access(text,text,text,text,text) TO service_role;

COMMIT;
