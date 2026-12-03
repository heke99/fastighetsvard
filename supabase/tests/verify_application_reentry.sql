-- Verify application reentry through the portal and property-scoped staff commands.
BEGIN;

DO $test$
DECLARE
  v_org text := gen_random_uuid()::text;
  v_other_org text := v_org || '-other-org';
  v_property text := v_org || '-property';
  v_unit text := v_org || '-unit';
  v_original text := v_org || '-original';
  v_relisting text := v_org || '-relisting';
  v_alternate text := v_org || '-alternate';
  v_foreign_listing text := v_org || '-foreign';
  v_person text := v_org || '-person';
  v_other_person text := v_org || '-other-person';
  v_applicant_auth uuid := gen_random_uuid();
  v_staff_auth uuid := gen_random_uuid();
  v_outside_staff_auth uuid := gen_random_uuid();
  v_other_applicant_auth uuid := gen_random_uuid();
  v_payload jsonb := jsonb_build_object(
    'message', 'Jag vill söka lokalen för min verksamhet.',
    'consentVersion', 'privacy-notice-ack-v1',
    'consentTextHash', repeat('a', 64)
  );
  v_application text;
  v_successor text;
  v_receipt jsonb;
BEGIN
  INSERT INTO public."Organization" (id, name, "legalName") VALUES
    (v_org, 'Reentry', 'Reentry AB'), (v_other_org, 'Other organization', 'Other AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (v_org, 'Reentry', v_org, 'Reentry AB', true),
    (v_other_org, 'Other organization', v_other_org, 'Other AB', true);
  INSERT INTO public."Property" (id, "organizationId", name, address, city) VALUES
    (v_property, v_org, 'Assigned', 'Testgatan 1', 'Teststad'),
    (v_org || '-outside-property', v_org, 'Unassigned', 'Testgatan 2', 'Teststad'),
    (v_org || '-foreign-property', v_other_org, 'Foreign', 'Testgatan 3', 'Teststad');
  INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, status, address, city, rent)
  VALUES (v_unit, v_org, v_property, '1', 'OFFICE', 'PUBLISHED', 'Testgatan 1', 'Teststad', 5000),
    (v_org || '-foreign-unit', v_other_org, v_org || '-foreign-property', '1',
      'OFFICE', 'PUBLISHED', 'Testgatan 3', 'Teststad', 5000);
  INSERT INTO public."Listing" (id, "organizationId", "unitId", title, slug, description, category, status, rent)
  VALUES (v_original, v_org, v_unit, 'Originalannons', v_original, 'Testbeskrivning', 'COMMERCIAL', 'PUBLISHED', 5000),
    (v_relisting, v_org, v_unit, 'Ny annons', v_relisting, 'Testbeskrivning', 'COMMERCIAL', 'PUBLISHED', 5000),
    (v_alternate, v_org, v_unit, 'Annan annons', v_alternate, 'Testbeskrivning', 'COMMERCIAL', 'PUBLISHED', 5000),
    (v_foreign_listing, v_other_org, v_org || '-foreign-unit', 'Annan organisation',
      v_foreign_listing, 'Testbeskrivning', 'COMMERCIAL', 'PUBLISHED', 5000);

  INSERT INTO auth.users (id, email) VALUES
    (v_applicant_auth, v_person || '@example.test'),
    (v_other_applicant_auth, v_other_person || '@example.test'),
    (v_staff_auth, v_org || '-staff@example.test'),
    (v_outside_staff_auth, v_org || '-outside-staff@example.test');
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName") VALUES
    (v_person, v_org, 'Första', 'Sökande'), (v_other_person, v_org, 'Andra', 'Sökande');
  INSERT INTO public."User" (id, "authUserId", "organizationId", "personId", email) VALUES
    (v_org || '-applicant', v_applicant_auth, v_org, v_person, v_person || '@example.test'),
    (v_org || '-other-applicant', v_other_applicant_auth, v_org, v_other_person, v_other_person || '@example.test'),
    (v_org || '-staff', v_staff_auth, v_org, NULL, v_org || '-staff@example.test'),
    (v_org || '-outside-staff', v_outside_staff_auth, v_org, NULL, v_org || '-outside-staff@example.test');
  INSERT INTO public."Role" (id, "organizationId", name, slug)
  VALUES (v_org || '-role', v_org, 'Review', 'review');
  INSERT INTO public."RolePermission" ("roleId", permission) VALUES (v_org || '-role', 'applications:update');
  INSERT INTO public."UserRole" ("userId", "roleId", "propertyId") VALUES
    (v_org || '-staff', v_org || '-role', v_property),
    (v_org || '-outside-staff', v_org || '-role', v_org || '-outside-property');

  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claim.sub', v_applicant_auth::text, true);
  SET LOCAL ROLE authenticated;

  v_application := public.submit_rental_application(
    v_original, v_person, v_payload, 'original', 'original'
  )->>'applicationId';
  IF v_application IS NULL
    OR public.current_person_active_application_id(v_relisting) IS DISTINCT FROM v_application THEN
    RAISE EXCEPTION 'a pending case did not block a different listing for the same unit';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', v_staff_auth::text, true);
  PERFORM public.change_application_status(v_application, 'SUBMITTED', 'RECEIVED', NULL);
  PERFORM public.change_application_status(v_application, 'RECEIVED', 'UNDER_REVIEW', NULL);
  PERFORM public.change_application_status(v_application, 'UNDER_REVIEW', 'NOT_QUALIFIED', NULL);

  PERFORM set_config('request.jwt.claim.sub', v_applicant_auth::text, true);
  IF public.current_person_active_application_id(v_original) IS DISTINCT FROM v_application
    OR NOT public.current_person_has_active_application(v_original)
    OR public.current_person_active_application_id(v_relisting) IS NOT NULL
    OR public.current_person_has_active_application(v_relisting)
    OR public.current_person_active_application_count() <> 0 THEN
    RAISE EXCEPTION 'NOT_QUALIFIED did not block only its original listing';
  END IF;
  BEGIN
    PERFORM public.submit_rental_application(v_original, v_person, v_payload, 'repeat-original', 'repeat-original');
    RAISE EXCEPTION 'same listing accepted a duplicate after NOT_QUALIFIED';
  EXCEPTION WHEN unique_violation THEN
    IF SQLERRM <> 'active_application_exists' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.submit_rental_application(v_foreign_listing, v_person, v_payload, 'other-org', 'other-org');
    RAISE EXCEPTION 'applicant submitted to a listing outside their organization';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'organization_mismatch' THEN RAISE; END IF;
  END;

  v_receipt := public.submit_rental_application(v_relisting, v_person, v_payload, 'successor', 'successor');
  v_successor := v_receipt->>'applicationId';
  IF v_successor IS NULL OR v_successor = v_application
    OR public.submit_rental_application(v_relisting, v_person, v_payload, 'successor', 'successor') IS DISTINCT FROM v_receipt
    OR public.current_person_active_application_id(v_original) IS DISTINCT FROM v_application
    OR public.current_person_active_application_id(v_alternate) IS DISTINCT FROM v_successor
    OR public.current_person_active_application_id(v_foreign_listing) IS NOT NULL
    OR public.current_person_active_application_count() <> 1 THEN
    RAISE EXCEPTION 'successor receipt, lookup, or portal count did not respect application scope';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', v_other_applicant_auth::text, true);
  IF public.current_person_active_application_id(v_alternate) IS NOT NULL THEN
    RAISE EXCEPTION 'a different person received the original applicant ID';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', v_outside_staff_auth::text, true);
  BEGIN
    PERFORM public.change_application_status(v_application, 'NOT_QUALIFIED', 'UNDER_REVIEW', NULL);
    RAISE EXCEPTION 'staff without property scope reopened an application';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'permission_denied' THEN RAISE; END IF;
  END;

  PERFORM set_config('request.jwt.claim.sub', v_staff_auth::text, true);
  BEGIN
    PERFORM public.change_application_status(v_application, 'NOT_QUALIFIED', 'UNDER_REVIEW', NULL);
    RAISE EXCEPTION 'reopening created a second pending application';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    IF SQLERRM <> 'application_reopen_conflict' THEN RAISE; END IF;
  END;

  PERFORM set_config('request.jwt.claim.sub', v_applicant_auth::text, true);
  PERFORM public.withdraw_rental_application(v_successor, v_person, NULL);
  PERFORM set_config('request.jwt.claim.sub', v_staff_auth::text, true);
  IF public.change_application_status(v_application, 'NOT_QUALIFIED', 'UNDER_REVIEW', NULL)->>'status'
    IS DISTINCT FROM 'UNDER_REVIEW' THEN
    RAISE EXCEPTION 'reopening failed after the newer application was withdrawn';
  END IF;

  RESET ROLE;
  -- Seed a signed application as if its previous tenancy had already finished.
  UPDATE public."Application" SET status = 'CONTRACT_SIGNED' WHERE id = v_application;
  INSERT INTO public."Application" ("organizationId", "listingId", "mainApplicantPersonId", status) VALUES
    (v_org, v_relisting, v_person, 'CLOSED'), (v_org, v_relisting, v_person, 'DECLINED');

  PERFORM set_config('request.jwt.claim.sub', v_applicant_auth::text, true);
  SET LOCAL ROLE authenticated;
  IF public.current_person_active_application_id(v_original) IS DISTINCT FROM v_application
    OR public.current_person_active_application_id(v_relisting) IS NOT NULL
    OR public.current_person_active_application_count() <> 0 THEN
    RAISE EXCEPTION 'CONTRACT_SIGNED did not block only its original listing';
  END IF;
  BEGIN
    PERFORM public.submit_rental_application(v_original, v_person, v_payload, 'repeat-signed', 'repeat-signed');
    RAISE EXCEPTION 'same listing accepted a duplicate after CONTRACT_SIGNED';
  EXCEPTION WHEN unique_violation THEN
    IF SQLERRM <> 'active_application_exists' THEN RAISE; END IF;
  END;
  IF public.submit_rental_application(v_relisting, v_person, v_payload, 'after-signing', 'after-signing')->>'applicationId'
    IS NULL THEN
    RAISE EXCEPTION 'CONTRACT_SIGNED blocked a new listing or an existing terminal exception was removed';
  END IF;

  SET LOCAL ROLE anon;
  BEGIN
    PERFORM public.current_person_active_application_id(v_original);
    RAISE EXCEPTION 'anon accessed the session-bound application ID';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;
END;
$test$;

ROLLBACK;
