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
  property_a text := gen_random_uuid()::text;
  property_b text := gen_random_uuid()::text;
  assignment_a text := gen_random_uuid()::text;
  assignment_b text := gen_random_uuid()::text;
  reviewed jsonb;
  receipt jsonb;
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

  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
    VALUES(org_id,'Staff Fixture','staff-fixture-'||org_id,'Staff Fixture AB',true);
  INSERT INTO public."Property" (id,"organizationId",name,address,city)
    VALUES(property_a,org_id,'Property A','Test 1','Teststad'),(property_b,org_id,'Property B','Test 2','Teststad');
  INSERT INTO public."UserRole" (id,"userId","roleId","propertyId")
    VALUES(assignment_a,staff_id,staff_role,property_a),(assignment_b,staff_id,staff_role,property_b);
  INSERT INTO public."RolePermission" ("roleId",permission) VALUES(staff_role,'listings:read');

  EXECUTE 'SET LOCAL ROLE service_role';
  BEGIN
    PERFORM public.review_staff_role_change(org_id, staff_id, owner_id, staff_role, ARRAY[]::text[], NULL);
    RAISE EXCEPTION 'non_admin_role_review_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  reviewed := public.review_staff_role_change(org_id, owner_id, staff_id, owner_role, ARRAY[assignment_a], NULL);
  EXECUTE 'RESET ROLE';
  IF jsonb_array_length(reviewed->'before') <> 3 OR jsonb_array_length(reviewed->'after') <> 2
    OR reviewed->'before'->1->'permissions' <> '["listings:read"]'::jsonb
    OR reviewed->'after'->0->>'roleId' <> owner_role
    OR reviewed->'after'->1->>'propertyId' <> property_b
    OR NOT EXISTS (SELECT 1 FROM public."UserRole" WHERE id = assignment_a) THEN
    RAISE EXCEPTION 'incorrect_role_review: %', reviewed;
  END IF;
  INSERT INTO public."RolePermission" ("roleId",permission) VALUES(staff_role,'offers:create');
  EXECUTE 'SET LOCAL ROLE service_role';
  BEGIN
    PERFORM public.review_staff_role_change(org_id, owner_id, staff_id, owner_role, ARRAY[assignment_a], reviewed->>'version');
    RAISE EXCEPTION 'stale_role_review_saved';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
  END;
  reviewed := public.review_staff_role_change(org_id, owner_id, staff_id, owner_role, ARRAY[assignment_a], NULL);
  BEGIN
    PERFORM public.review_staff_role_change(org_id, owner_id, staff_id, owner_role, ARRAY[assignment_b], reviewed->>'version');
    RAISE EXCEPTION 'unreviewed_property_role_removal_saved';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
  END;
  receipt := public.review_staff_role_change(org_id, owner_id, staff_id, owner_role, ARRAY[assignment_a], reviewed->>'version');
  IF receipt IS DISTINCT FROM public.review_staff_role_change(org_id, owner_id, staff_id, owner_role, ARRAY[assignment_a], reviewed->>'version')
    OR receipt <> '{"saved":true}'::jsonb THEN RAISE EXCEPTION 'role_review_receipt_failed'; END IF;
  EXECUTE 'RESET ROLE';
  IF EXISTS (SELECT 1 FROM public."UserRole" WHERE id = assignment_a)
    OR NOT EXISTS (SELECT 1 FROM public."UserRole" WHERE id = assignment_b)
    OR (SELECT count(*) FROM public."AuditEvent" WHERE "entityId"=staff_id AND action='staff_property_roles_removed') <> 1 THEN
    RAISE EXCEPTION 'reviewed_property_assignments_not_saved';
  END IF;

  PERFORM public.update_staff_access(org_id, owner_id, staff_id, 'reassign', owner_role);
  IF EXISTS (SELECT 1 FROM public."UserRole" WHERE "userId" = staff_id AND "roleId" = staff_role AND "propertyId" IS NULL)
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
