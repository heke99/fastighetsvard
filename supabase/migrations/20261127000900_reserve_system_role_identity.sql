BEGIN;

CREATE OR REPLACE FUNCTION public.current_user_context()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT jsonb_build_object(
    'id', u."id",
    'email', u."email",
    'organizationId', u."organizationId",
    'personId', u."personId",
    'supplierId', u."supplierId",
    'permissions', COALESCE((
      SELECT jsonb_agg(DISTINCT rp."permission" ORDER BY rp."permission")
      FROM public."UserRole" ur
      JOIN public."Role" r ON r."id" = ur."roleId"
      JOIN public."RolePermission" rp ON rp."roleId" = r."id"
      WHERE ur."userId" = u."id"
        AND (r."organizationId" IS NULL OR r."organizationId" = u."organizationId")
        AND ur."propertyId" IS NULL
    ), '[]'::jsonb),
    'roleSlugs', COALESCE((
      SELECT to_jsonb(array_agg(DISTINCT
        CASE
          WHEN ur."propertyId" IS NOT NULL THEN 'property-scoped-staff'
          WHEN r."organizationId" IS NULL AND r."isSystem" THEN r."slug"
          ELSE 'custom:' || r."slug"
        END
      ))
      FROM public."UserRole" ur
      JOIN public."Role" r ON r."id" = ur."roleId"
      WHERE ur."userId" = u."id"
        AND (r."organizationId" IS NULL OR r."organizationId" = u."organizationId")
        AND (
          ur."propertyId" IS NULL
          OR (
            (r."organizationId" IS NOT NULL OR r."slug" NOT IN ('contractor', 'tenant'))
            AND EXISTS (
              SELECT 1 FROM public."Property" p
              WHERE p."id" = ur."propertyId" AND p."organizationId" = u."organizationId"
            )
          )
        )
    ), '[]'::jsonb),
    'roleNames', COALESCE((
      SELECT jsonb_agg(DISTINCT r."name" ORDER BY r."name")
      FROM public."UserRole" ur
      JOIN public."Role" r ON r."id" = ur."roleId"
      WHERE ur."userId" = u."id"
        AND (r."organizationId" IS NULL OR r."organizationId" = u."organizationId")
        AND (
          ur."propertyId" IS NULL
          OR (
            (r."organizationId" IS NOT NULL OR r."slug" NOT IN ('contractor', 'tenant'))
            AND EXISTS (
              SELECT 1 FROM public."Property" p
              WHERE p."id" = ur."propertyId" AND p."organizationId" = u."organizationId"
            )
          )
        )
    ), '[]'::jsonb),
    'propertyPermissions', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('propertyId', scoped.property_id, 'permissions', scoped.permissions)
        ORDER BY scoped.property_id)
      FROM (
        SELECT ur."propertyId" AS property_id,
          jsonb_agg(DISTINCT rp."permission" ORDER BY rp."permission") AS permissions
        FROM public."UserRole" ur
        JOIN public."Property" p ON p."id" = ur."propertyId" AND p."organizationId" = u."organizationId"
        JOIN public."Role" r ON r."id" = ur."roleId"
        JOIN public."RolePermission" rp ON rp."roleId" = r."id"
        WHERE ur."userId" = u."id"
          AND (r."organizationId" IS NULL OR r."organizationId" = u."organizationId")
        GROUP BY ur."propertyId"
      ) scoped
    ), '[]'::jsonb),
    'person', CASE WHEN p."id" IS NULL THEN NULL ELSE jsonb_build_object(
      'id', p."id",
      'firstName', p."firstName",
      'lastName', p."lastName",
      'roles', COALESCE((
        SELECT jsonb_agg(pr."role" ORDER BY pr."role")
        FROM public."PersonRole" pr
        WHERE pr."personId" = p."id"
      ), '[]'::jsonb)
    ) END
  )
  FROM public."User" u
  LEFT JOIN public."Person" p
    ON p."id" = u."personId"
   AND p."organizationId" = u."organizationId"
  WHERE u."authUserId" = auth.uid()
    AND u."isActive" = true
$function$;


CREATE OR REPLACE FUNCTION public.create_custom_role(
  p_organization_id text,
  p_actor_user_id text,
  p_name text,
  p_slug text,
  p_description text,
  p_permissions text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_role_id text := gen_random_uuid()::text;
  v_permission text;
  v_resource text;
  v_action text;
  v_resources constant text[] := ARRAY[
    'organizations','persons','users','roles','properties','buildings','units',
    'listings','applications','viewings','offers','contracts','terminations',
    'inspections','invoices','payments','maintenance','workorders','suppliers',
    'documents','messages','notifications','integrations','webhooks','apikeys',
    'imports','reports','audit','settings'
  ];
  v_actions constant text[] := ARRAY['read','create','update','delete','approve','export','*'];
BEGIN
  PERFORM public.assert_service_role();
  IF nullif(trim(p_name), '') IS NULL
     OR nullif(trim(p_slug), '') IS NULL
     OR nullif(trim(p_description), '') IS NULL
     OR coalesce(array_length(p_permissions, 1), 0) = 0 THEN
    RAISE EXCEPTION 'invalid_role';
  END IF;
  -- The service-role caller is not sufficient authorization on its own. The
  -- named actor must still be an active user in the same organization and hold
  -- the canonical permission to create roles through an organization-scoped or
  -- global system role.
  IF NOT EXISTS (
    SELECT 1
    FROM public."User" u
    JOIN public."UserRole" ur ON ur."userId" = u."id"
    JOIN public."Role" r ON r."id" = ur."roleId"
    JOIN public."RolePermission" rp ON rp."roleId" = r."id"
    WHERE u."id" = p_actor_user_id
      AND u."organizationId" = p_organization_id
      AND u."isActive" = true
      AND ur."propertyId" IS NULL
      AND (r."organizationId" IS NULL OR r."organizationId" = p_organization_id)
      AND rp."permission" IN ('*', 'roles:*', 'roles:create')
  ) THEN
    RAISE EXCEPTION 'role_actor_forbidden';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public."Role"
    WHERE "isSystem" AND "organizationId" IS NULL AND "slug" = lower(trim(p_slug))
  ) THEN
    RAISE EXCEPTION 'reserved_role_slug';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public."Role"
    WHERE "organizationId" = p_organization_id AND "slug" = p_slug
  ) THEN
    RAISE EXCEPTION 'role_slug_exists';
  END IF;

  IF '*' = ANY(p_permissions) AND NOT EXISTS (
    SELECT 1
    FROM public."User" u
    JOIN public."UserRole" ur ON ur."userId" = u."id"
    JOIN public."Role" r ON r."id" = ur."roleId"
    WHERE u."id" = p_actor_user_id
      AND u."organizationId" = p_organization_id
      AND u."isActive" = true
      AND ur."propertyId" IS NULL
      AND (r."organizationId" IS NULL OR r."organizationId" = p_organization_id)
      AND r."slug" = 'superadmin' AND r."organizationId" IS NULL AND r."isSystem"
  ) THEN
    RAISE EXCEPTION 'privileged_role_assignment_denied';
  END IF;

  FOREACH v_permission IN ARRAY p_permissions LOOP
    v_permission := trim(v_permission);
    IF v_permission = '*' THEN CONTINUE; END IF;
    IF v_permission !~ '^[a-z]+:[a-z*]+$' THEN
      RAISE EXCEPTION 'invalid_permission:%', v_permission;
    END IF;
    v_resource := split_part(v_permission, ':', 1);
    v_action := split_part(v_permission, ':', 2);
    IF NOT (v_resource = ANY(v_resources)) OR NOT (v_action = ANY(v_actions)) THEN
      RAISE EXCEPTION 'invalid_permission:%', v_permission;
    END IF;
  END LOOP;

  INSERT INTO public."Role" (
    "id", "organizationId", "name", "slug", "description", "isSystem"
  ) VALUES (
    v_role_id, p_organization_id, trim(p_name), trim(p_slug), trim(p_description), false
  );

  FOREACH v_permission IN ARRAY p_permissions LOOP
    INSERT INTO public."RolePermission" ("id", "roleId", "permission")
    VALUES (gen_random_uuid()::text, v_role_id, trim(v_permission))
    ON CONFLICT ("roleId", "permission") DO NOTHING;
  END LOOP;

  INSERT INTO public."AuditEvent" (
    "id", "organizationId", "userId", "actorType", "actorId", "action",
    "entityType", "entityId", "after"
  ) VALUES (
    gen_random_uuid()::text, p_organization_id, p_actor_user_id, 'user',
    p_actor_user_id, 'create', 'role', v_role_id,
    jsonb_build_object(
      'name', trim(p_name),
      'description', trim(p_description),
      'permissions', to_jsonb(p_permissions)
    )
  );
  RETURN jsonb_build_object('roleId', v_role_id);
END
$function$;


CREATE OR REPLACE FUNCTION public.provision_staff_user(
  p_auth_user_id uuid,
  p_organization_id text,
  p_email text,
  p_first_name text,
  p_last_name text,
  p_role_id text,
  p_actor_user_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $function$
DECLARE
  v_auth auth.users%ROWTYPE;
  v_role public."Role"%ROWTYPE;
  v_person_id text := gen_random_uuid()::text;
  v_user_id text := gen_random_uuid()::text;
  v_email text := lower(trim(p_email));
  v_actor_is_superadmin boolean := false;
  v_actor_can_create_users boolean := false;
  v_claim_mode text;
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'service_role_required'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public."User" u
    WHERE u."id" = p_actor_user_id
      AND u."organizationId" = p_organization_id
      AND u."isActive" = true
  ) THEN RAISE EXCEPTION 'actor_not_found'; END IF;

  SELECT
    COALESCE(bool_or(r."slug" = 'superadmin' AND r."organizationId" IS NULL AND r."isSystem"), false),
    COALESCE(bool_or(rp."permission" IN ('*', 'users:*', 'users:create')), false)
  INTO v_actor_is_superadmin, v_actor_can_create_users
  FROM public."UserRole" ur
  JOIN public."Role" r ON r."id" = ur."roleId"
  LEFT JOIN public."RolePermission" rp ON rp."roleId" = r."id"
  WHERE ur."userId" = p_actor_user_id
    AND ur."propertyId" IS NULL
    AND (r."organizationId" IS NULL OR r."organizationId" = p_organization_id);

  IF NOT v_actor_can_create_users THEN RAISE EXCEPTION 'permission_denied'; END IF;

  SELECT * INTO v_auth FROM auth.users WHERE id = p_auth_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'auth_user_not_found'; END IF;
  IF lower(v_auth.email) <> v_email THEN RAISE EXCEPTION 'auth_email_mismatch'; END IF;

  v_claim_mode := COALESCE(v_auth.raw_user_meta_data->>'claim_mode', '');
  IF v_auth.email_confirmed_at IS NULL
     AND v_claim_mode NOT IN ('staff_invitation', 'bootstrap') THEN
    RAISE EXCEPTION 'managed_auth_invitation_required';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public."User"
    WHERE "authUserId" = p_auth_user_id OR lower("email") = v_email
  ) THEN RAISE EXCEPTION 'user_already_exists'; END IF;

  SELECT * INTO v_role
  FROM public."Role"
  WHERE "id" = p_role_id
    AND ("organizationId" = p_organization_id OR "organizationId" IS NULL)
  FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'role_not_found'; END IF;

  IF v_role."slug" IN ('superadmin', 'org-admin') AND NOT v_actor_is_superadmin THEN
    RAISE EXCEPTION 'privileged_role_assignment_denied';
  END IF;

  INSERT INTO public."Person" (
    "id", "organizationId", "firstName", "lastName", "email"
  ) VALUES (
    v_person_id, p_organization_id, trim(p_first_name), trim(p_last_name), v_email
  );

  INSERT INTO public."User" (
    "id", "authUserId", "organizationId", "personId", "email",
    "emailVerifiedAt", "isActive"
  ) VALUES (
    v_user_id, p_auth_user_id, p_organization_id, v_person_id, v_email,
    v_auth.email_confirmed_at, v_auth.email_confirmed_at IS NOT NULL
  );

  INSERT INTO public."UserRole" ("userId", "roleId") VALUES (v_user_id, v_role."id");

  INSERT INTO public."AuditEvent" (
    "organizationId", "userId", "actorType", "actorId", "action",
    "entityType", "entityId", "after"
  ) VALUES (
    p_organization_id, p_actor_user_id, 'user', p_actor_user_id, 'create',
    'user', v_user_id,
    jsonb_build_object(
      'email', v_email,
      'role', v_role."slug",
      'activationPending', v_auth.email_confirmed_at IS NULL
    )
  );

  RETURN jsonb_build_object(
    'userId', v_user_id,
    'personId', v_person_id,
    'roleSlug', v_role."slug",
    'roleName', v_role."name",
    'activationPending', v_auth.email_confirmed_at IS NULL
  );
END
$function$;


COMMIT;
