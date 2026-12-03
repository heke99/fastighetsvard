BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  actor_auth uuid := gen_random_uuid();
  person_id text := org_id || '-person';
  commercial_id text := org_id || '-commercial';
  residential_id text := org_id || '-residential';
  legacy_id text := org_id || '-legacy';
  paused_id text := org_id || '-paused';
  consent_payload jsonb := jsonb_build_object(
    'consentVersion', 'privacy-notice-ack-v1', 'consentTextHash', repeat('a', 64));
  commercial_message text := E'Verksamhet: Syntetisk lokal\n\nAnvändning av lokalen: Lokal för syntetisk testverksamhet.';
  commercial_payload jsonb;
  residential_payload jsonb;
  invalid_payload jsonb;
  receipt jsonb;
  application_id text;
BEGIN
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (org_id, 'Test', 'Test AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
    VALUES (org_id, 'Test', org_id, 'Test AB', true);
  INSERT INTO public."Property" (id, "organizationId", name, address, city)
    VALUES (org_id || '-property', org_id, 'Test', 'Testgata 1', 'Teststad');
  INSERT INTO auth.users (id, email) VALUES (actor_auth, person_id || '@example.invalid');
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName")
    VALUES (person_id, org_id, 'Syntetisk', 'Sökande');
  INSERT INTO public."User" ("authUserId", "organizationId", "personId", email, "isActive", "emailVerifiedAt")
    VALUES (actor_auth, org_id, person_id, person_id || '@example.invalid', true, CURRENT_TIMESTAMP);

  INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, status, address, city, rent)
    VALUES (commercial_id || '-unit', org_id, org_id || '-property', '1', 'OFFICE', 'PUBLISHED', 'Testgata 1', 'Teststad', 5000),
           (residential_id || '-unit', org_id, org_id || '-property', '2', 'APARTMENT', 'PUBLISHED', 'Testgata 1', 'Teststad', 5000),
           (legacy_id || '-unit', org_id, org_id || '-property', '3', 'OFFICE', 'PUBLISHED', 'Testgata 1', 'Teststad', 5000),
           (paused_id || '-unit', org_id, org_id || '-property', '4', 'OFFICE', 'PUBLISHED', 'Testgata 1', 'Teststad', 5000);
  INSERT INTO public."Listing" (id, "organizationId", "unitId", title, slug, description, category, status, rent)
    VALUES (commercial_id, org_id, commercial_id || '-unit', 'Lokal', commercial_id, 'Syntetisk lokal', 'COMMERCIAL', 'PUBLISHED', 5000),
           (residential_id, org_id, residential_id || '-unit', 'Bostad', residential_id, 'Syntetisk bostad', 'RENTAL', 'PUBLISHED', 5000),
           (legacy_id, org_id, legacy_id || '-unit', 'Äldre lokal', legacy_id, 'Syntetisk lokal', 'COMMERCIAL', 'PUBLISHED', 5000),
           (paused_id, org_id, paused_id || '-unit', 'Pausad lokal', paused_id, 'Syntetisk lokal', 'COMMERCIAL', 'PAUSED', 5000);

  commercial_payload := consent_payload || jsonb_build_object(
    'employment', NULL, 'monthlyIncome', NULL, 'message', commercial_message,
    'isInternalTransfer', false, 'coApplicants', '[]'::jsonb);
  residential_payload := consent_payload || jsonb_build_object('employment', 'anstalld', 'monthlyIncome', 25000);

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claim.sub', actor_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', actor_auth)::text, true);

  FOREACH invalid_payload IN ARRAY ARRAY[
    commercial_payload - 'message',
    commercial_payload - 'consentVersion',
    commercial_payload || jsonb_build_object('message', 12345),
    commercial_payload || jsonb_build_object('message', repeat('a', 4001))
  ] LOOP
    BEGIN
      PERFORM public.submit_rental_application(commercial_id, person_id, invalid_payload, 'invalid-commercial', 'invalid');
      RAISE EXCEPTION 'Invalid commercial payload was accepted';
    EXCEPTION WHEN invalid_parameter_value THEN
      IF SQLERRM <> 'application_payload_invalid' THEN RAISE; END IF;
    END;
  END LOOP;

  BEGIN
    PERFORM public.submit_rental_application(residential_id, person_id, commercial_payload, 'invalid-residential', 'invalid');
    RAISE EXCEPTION 'Residential income validation was skipped';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM <> 'application_payload_invalid' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.submit_rental_application(paused_id, person_id, commercial_payload, 'paused', 'paused');
    RAISE EXCEPTION 'Paused local listing accepted a submission';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'listing_not_open' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.submit_rental_application(commercial_id, org_id || '-other-person', commercial_payload, 'foreign', 'foreign');
    RAISE EXCEPTION 'Submission on behalf of another person was accepted';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'person_mismatch' THEN RAISE; END IF;
  END;

  receipt := public.submit_rental_application(commercial_id, person_id, commercial_payload, 'commercial', 'commercial');
  application_id := receipt->>'applicationId';
  IF application_id IS NULL OR receipt->>'status' IS DISTINCT FROM 'SUBMITTED'
    OR public.submit_rental_application(commercial_id, person_id, commercial_payload, 'commercial', 'commercial') IS DISTINCT FROM receipt
  THEN RAISE EXCEPTION 'Commercial submission did not return the same durable receipt'; END IF;
  PERFORM public.submit_rental_application(residential_id, person_id, residential_payload, 'residential', 'residential');
  PERFORM public.submit_rental_application(legacy_id, person_id, residential_payload, 'legacy', 'legacy');

  RESET ROLE;
  IF NOT EXISTS (
    SELECT 1 FROM public."Application"
    WHERE id = application_id AND "listingId" = commercial_id AND "mainApplicantPersonId" = person_id
      AND status = 'SUBMITTED' AND employment IS NULL AND "monthlyIncome" IS NULL AND message = commercial_message
  ) OR (SELECT count(*) FROM public."Application" WHERE "organizationId" = org_id) <> 3
    OR (SELECT count(*) FROM public."ApplicationSnapshot"
        WHERE "applicationId" = application_id AND snapshot->'submittedPayload'->>'message' = commercial_message) <> 1
    OR (SELECT count(*) FROM public."OutboxEvent"
        WHERE "aggregateId" = application_id AND "eventType" = 'application.submitted') <> 1
  THEN RAISE EXCEPTION 'Commercial submission did not save exactly one application, snapshot and outbox event'; END IF;
END;
$test$;

ROLLBACK;
