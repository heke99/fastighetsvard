BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  other_org_id text := gen_random_uuid()::text;
  owner_id text := gen_random_uuid()::text;
  staff_id text := gen_random_uuid()::text;
  outsider_id text := gen_random_uuid()::text;
  auth_owner uuid := gen_random_uuid();
  auth_staff uuid := gen_random_uuid();
  auth_outsider uuid := gen_random_uuid();
  owner_role text;
  staff_role text := gen_random_uuid()::text;
  other_role text := gen_random_uuid()::text;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

  INSERT INTO public."Organization" (id, name, "legalName")
  VALUES (org_id, 'Stab', 'Stab AB'), (other_org_id, 'Annan', 'Annan AB');
  INSERT INTO auth.users (id, email, raw_user_meta_data)
  VALUES (auth_owner, 'owner@example.test', '{"claim_mode":"staff_invitation"}'),
    (auth_staff, 'staff@example.test', '{"claim_mode":"staff_invitation"}'),
    (auth_outsider, 'outsider@example.test', '{"claim_mode":"staff_invitation"}');
  INSERT INTO public."User" (id, "authUserId", "organizationId", email, "isActive")
  VALUES (owner_id, auth_owner, org_id, 'owner@example.test', true),
    (staff_id, auth_staff, org_id, 'staff@example.test', true),
    (outsider_id, auth_outsider, other_org_id, 'outsider@example.test', true);
  SELECT id INTO STRICT owner_role FROM public."Role"
  WHERE slug = 'superadmin' AND "isSystem" AND "organizationId" IS NULL;
  INSERT INTO public."Role" (id, "organizationId", name, slug)
  VALUES (staff_role, org_id, 'Personal', 'staff-test'),
    (other_role, other_org_id, 'Personal', 'staff-test');
  INSERT INTO public."UserRole" ("userId", "roleId") VALUES
    (owner_id, owner_role), (staff_id, staff_role), (outsider_id, other_role);

  BEGIN
    PERFORM public.update_staff_access(org_id, owner_id, owner_id, 'deactivate');
    RAISE EXCEPTION 'guard_missing';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'last_active_superadmin' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.update_staff_access(org_id, owner_id, owner_id, 'reassign', staff_role);
    RAISE EXCEPTION 'guard_missing';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'last_active_superadmin' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.update_staff_access(org_id, owner_id, outsider_id, 'deactivate');
    RAISE EXCEPTION 'guard_missing';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'staff_account_not_found' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.update_staff_access(org_id, staff_id, staff_id, 'reassign', owner_role);
    RAISE EXCEPTION 'guard_missing';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'permission_denied' THEN RAISE; END IF;
  END;

  PERFORM public.update_staff_access(org_id, owner_id, staff_id, 'reassign', owner_role);
  IF EXISTS (SELECT 1 FROM public."UserRole" WHERE "userId" = staff_id AND "roleId" = staff_role)
     OR NOT EXISTS (SELECT 1 FROM public."UserRole" WHERE "userId" = staff_id AND "roleId" = owner_role) THEN
    RAISE EXCEPTION 'role_not_replaced';
  END IF;
  PERFORM public.update_staff_access(org_id, owner_id, staff_id, 'deactivate');
  UPDATE auth.users SET email_confirmed_at = now() WHERE id = auth_staff;
  PERFORM public.reconcile_verified_auth_user(auth_staff);
  PERFORM set_config('request.jwt.claim.sub', auth_staff::text, true);
  IF (SELECT "isActive" FROM public."User" WHERE id = staff_id)
     OR public.current_user_context() IS NOT NULL THEN
    RAISE EXCEPTION 'staff_deactivation_not_enforced';
  END IF;
  IF (SELECT count(*) FROM public."AuditEvent"
      WHERE "organizationId" = org_id AND "actorId" = owner_id AND "entityId" = staff_id
      AND action IN ('staff_access_deactivated', 'staff_role_reassigned')) <> 2 THEN
    RAISE EXCEPTION 'staff_audit_history_missing';
  END IF;
END
$test$;

ROLLBACK;
