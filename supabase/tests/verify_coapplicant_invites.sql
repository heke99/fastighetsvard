BEGIN;

DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  main_auth uuid := gen_random_uuid();
  guest_auth uuid := gen_random_uuid();
  main_person text := org || '-main';
  guest_person text := org || '-guest';
  app text := org || '-application';
  email text := org || '-guest@example.invalid';
  token text;
  old_token text;
BEGIN
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (org, 'Test AB', 'Test AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (org, 'Test AB', org, 'Test AB', true);
  INSERT INTO public."Property" (id, "organizationId", name, address, city)
  VALUES (org || '-property', org, 'Test', 'Testgatan 1', 'Teststad');
  INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, address, city)
  VALUES (org || '-unit', org, org || '-property', '1', 'APARTMENT', 'Testgatan 1', 'Teststad');
  INSERT INTO public."Listing" (id,"organizationId","unitId",title,slug,description,category,status,rent)
  VALUES (org || '-listing', org, org || '-unit', 'Test', org, 'Testbostad', 'RENTAL', 'PUBLISHED', 5000);
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName")
  VALUES (main_person, org, 'Test', 'Sökande'), (guest_person, org, 'Test', 'Medsökande');
  INSERT INTO auth.users (id, email)
  VALUES (main_auth, org || '-main@example.invalid'), (guest_auth, email);
  INSERT INTO public."User" (id, "authUserId", "organizationId", "personId", email, "emailVerifiedAt", "isActive")
  VALUES (org || '-main-user', main_auth, org, main_person, org || '-main@example.invalid', now(), true),
         (org || '-guest-user', guest_auth, org, guest_person, email, now(), true);
  UPDATE auth.users SET email_confirmed_at = now() WHERE id IN (guest_auth, main_auth);
  INSERT INTO public."Application" (id,"organizationId","listingId",status)
  VALUES (app, org, org || '-listing', 'SUBMITTED');
  INSERT INTO public."ApplicationMember" ("applicationId","personId",role)
  VALUES (app, main_person, 'MAIN_APPLICANT');

  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claim.sub', main_auth::text, true);
  old_token := public.create_application_coapplicant_invite(app, email);
  token := public.create_application_coapplicant_invite(app, upper(email));
  IF old_token = token THEN RAISE EXCEPTION 'invite_not_rotated'; END IF;

  IF has_table_privilege('authenticated', 'public."ApplicationCoApplicantInvite"', 'SELECT') THEN
    RAISE EXCEPTION 'invite_table_readable';
  END IF;
  BEGIN
    PERFORM public.accept_application_coapplicant_invite(token);
    RAISE EXCEPTION 'wrong_email_could_accept';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', guest_auth::text, true);
  BEGIN
    PERFORM public.accept_application_coapplicant_invite(old_token);
    RAISE EXCEPTION 'replaced_token_could_be_accepted';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL;
  END;
  IF public.accept_application_coapplicant_invite(token) IS DISTINCT FROM app OR
     public.accept_application_coapplicant_invite(token) IS DISTINCT FROM app THEN
    RAISE EXCEPTION 'invite_acceptance_failed';
  END IF;
  IF (SELECT count(*) FROM public."ApplicationMember" WHERE "applicationId" = app
       AND "personId" = guest_person AND role = 'CO_APPLICANT') <> 1 OR
     public.current_person_application_detail(app)->>'isMainApplicant' IS DISTINCT FROM 'false' OR
     public.current_person_application_detail(app)->>'canWithdraw' IS DISTINCT FROM 'false' OR
     public.current_person_application_detail(app)->>'coApplicantCount' IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'coapplicant_has_wrong_permissions';
  END IF;
  BEGIN
    PERFORM public.withdraw_rental_application(app, guest_person);
    RAISE EXCEPTION 'coapplicant_withdrew_application';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;
  IF (SELECT status FROM public."Application" WHERE id = app) <> 'SUBMITTED' THEN
    RAISE EXCEPTION 'denied_withdrawal_changed_application';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', main_auth::text, true);
  PERFORM public.withdraw_rental_application(app, main_person);
  IF (SELECT status FROM public."Application" WHERE id = app) <> 'WITHDRAWN' THEN
    RAISE EXCEPTION 'main_applicant_cannot_withdraw';
  END IF;
END;
$test$;

ROLLBACK;
