BEGIN;

DO $test$
DECLARE
  v_prefix text := gen_random_uuid()::text;
  v_org text := v_prefix || '-org';
  v_person text := v_prefix || '-person';
  v_email text := v_prefix || '@example.test';
  v_auth uuid := gen_random_uuid();
  v_token text := v_prefix || '-token';
  v_invitation jsonb;
  v_claim jsonb;
BEGIN
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (v_org, 'Recovery test', 'Recovery test AB');
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName", email)
  VALUES (v_person, v_org, 'Synthetic', 'Tenant', v_email);
  INSERT INTO public."PersonRole" ("personId", role) VALUES (v_person, 'TENANT');
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  EXECUTE 'SET LOCAL ROLE service_role';
  v_invitation := public.create_person_invitation(v_org, v_person, v_token, (CURRENT_TIMESTAMP + interval '1 day')::timestamp);
  EXECUTE 'RESET ROLE';

  -- Caller-controlled user metadata and a matching mailbox cannot bind identity.
  INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
  VALUES (v_auth, v_email, CURRENT_TIMESTAMP, jsonb_build_object('claim_mode','invitation','invitation_id',v_invitation->>'id'));
  EXECUTE 'SET LOCAL ROLE service_role';
  IF public.pending_invitation_auth_user(v_token) IS NOT NULL
    OR public.claim_bound_invitation(v_token,v_auth)->>'ok' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'untrusted metadata accepted';
  END IF;
  EXECUTE 'RESET ROLE';

  UPDATE auth.users SET raw_app_meta_data = jsonb_build_object(
    'faddebo_invitation_id', v_invitation->>'id', 'faddebo_invitation_person_id', v_person,
    'faddebo_invitation_org_id', v_org || '-wrong') WHERE id = v_auth;
  EXECUTE 'SET LOCAL ROLE service_role';
  IF public.pending_invitation_auth_user(v_token) IS NOT NULL THEN RAISE EXCEPTION 'foreign organization accepted'; END IF;
  EXECUTE 'RESET ROLE';

  UPDATE auth.users SET raw_app_meta_data = raw_app_meta_data || jsonb_build_object('faddebo_invitation_org_id',v_org)
  WHERE id = v_auth;
  EXECUTE 'SET LOCAL ROLE service_role';
  IF public.pending_invitation_auth_user(v_token) IS DISTINCT FROM v_auth THEN RAISE EXCEPTION 'bound identity not recoverable'; END IF;
  v_claim := public.claim_bound_invitation(v_token,v_auth);
  IF v_claim->>'ok' IS DISTINCT FROM 'true' OR v_claim->>'personId' IS DISTINCT FROM v_person THEN
    RAISE EXCEPTION 'bound claim failed: %', v_claim;
  END IF;
  IF public.pending_invitation_auth_user(v_token) IS NOT NULL THEN RAISE EXCEPTION 'claimed identity returned'; END IF;
  EXECUTE 'RESET ROLE';

  IF (SELECT count(*) FROM public."User" WHERE "authUserId" = v_auth AND "personId" = v_person) <> 1 THEN
    RAISE EXCEPTION 'claim did not persist exactly one account';
  END IF;
  IF has_function_privilege('authenticated','public.pending_invitation_auth_user(text)','EXECUTE')
    OR has_function_privilege('authenticated','public.claim_bound_invitation(text,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'application role can invoke service-only binding routines';
  END IF;
END;
$test$;

ROLLBACK;
