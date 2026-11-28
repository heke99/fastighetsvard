BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  actor_auth uuid := gen_random_uuid();
  actor_id text := org_id || '-actor';
  fake_role text := org_id || '-role';
  context jsonb;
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
END
$test$;

ROLLBACK;
