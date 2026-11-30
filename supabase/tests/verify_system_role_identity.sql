BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  actor_auth uuid := gen_random_uuid();
  actor_id text := org_id || '-actor';
  fake_role text := org_id || '-role';
  context jsonb;
  target_auth uuid := gen_random_uuid();
  target_email text := org_id || '-target@example.invalid';
  target_role text := org_id || '-wildcard';
  allowed_role text := org_id || '-limited';
  provisioned jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  INSERT INTO public."Organization" (id,name,"legalName") VALUES (org_id,'Fixture','Fixture AB');
  INSERT INTO auth.users (id,email) VALUES (actor_auth, org_id||'@example.invalid');
  INSERT INTO public."User" (id,"authUserId","organizationId",email,"isActive")
  VALUES (actor_id,actor_auth,org_id,org_id||'@example.invalid',true);
  -- A legacy locally named role must not acquire the system-owner identity.
  INSERT INTO public."Role" (id,"organizationId",name,slug,"isSystem")
  VALUES (fake_role,org_id,'Local owner','superadmin',false);
  INSERT INTO public."RolePermission" ("roleId",permission) VALUES (fake_role,'roles:create');
  INSERT INTO public."UserRole" ("userId","roleId") VALUES (actor_id,fake_role);

  PERFORM set_config('request.jwt.claim.sub', actor_auth::text, true);
  context := public.current_user_context();
  IF context->'roleSlugs' IS DISTINCT FROM '["custom:superadmin"]'::jsonb THEN
    RAISE EXCEPTION 'local_role_treated_as_system_role';
  END IF;
  BEGIN
    PERFORM public.create_custom_role(org_id,actor_id,'Fixture role','fixture-role','Fixture description',ARRAY['*']);
    RAISE EXCEPTION 'unexpected_wildcard_permission';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'privileged_role_assignment_denied' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.create_custom_role(org_id,actor_id,'Escalated role','escalated-role','Fixture description',ARRAY['apikeys:*']);
    RAISE EXCEPTION 'unexpected_delegation';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'permission_delegation_denied' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.create_custom_role(org_id,actor_id,'Reserved role','org-admin','Fixture description',ARRAY['persons:read']);
    RAISE EXCEPTION 'unexpected_reserved_role';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'reserved_role_slug' THEN RAISE; END IF;
  END;
  -- FAD-155: a legacy custom wildcard role cannot be delegated by an ordinary user creator.
  INSERT INTO public."RolePermission" ("roleId",permission) VALUES (fake_role,'users:create');
  INSERT INTO public."Role" (id,"organizationId",name,slug,"isSystem")
  VALUES (target_role,org_id,'Legacy privileged','legacy-privileged',false),
         (allowed_role,org_id,'Limited','limited',false);
  INSERT INTO public."RolePermission" ("roleId",permission)
  VALUES (target_role,'*'), (allowed_role,'roles:create');
  -- The real staff invitation starts unconfirmed and must not trigger self-service account creation.
  INSERT INTO auth.users (id,email,raw_user_meta_data)
  VALUES (target_auth,target_email,'{"claim_mode":"staff_invitation"}');
  BEGIN
    PERFORM public.provision_staff_user(target_auth,org_id,target_email,'Test','Staff',target_role,actor_id);
    RAISE EXCEPTION 'custom_wildcard_assignment_accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'permission_delegation_denied' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT 1 FROM public."User" WHERE "authUserId"=target_auth)
     OR EXISTS (SELECT 1 FROM public."Person" WHERE email=target_email) THEN
    RAISE EXCEPTION 'rejected_role_assignment_left_records';
  END IF;
  provisioned := public.provision_staff_user(target_auth,org_id,target_email,'Test','Staff',allowed_role,actor_id);
  IF NOT EXISTS (SELECT 1 FROM public."UserRole" WHERE "userId"=provisioned->>'userId' AND "roleId"=allowed_role) THEN
    RAISE EXCEPTION 'permitted_role_assignment_failed';
  END IF;
END
$test$;

ROLLBACK;
