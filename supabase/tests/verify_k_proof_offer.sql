-- K111. System and user closures have separate status evidence in the portal read model.
BEGIN;
SET LOCAL lock_timeout='2s';

DO $test$
DECLARE
  result jsonb;
  other_auth uuid:=gen_random_uuid();
  plan_version timestamp;
  v_org text := gen_random_uuid()::text;
  v_unit text := v_org || '-unit';
  v_listing text := v_org || '-listing';
  v_alternate text := v_org || '-alternate';
  v_person text := v_org || '-person';
  v_other_person text := v_org || '-other-person';
  v_auth uuid := gen_random_uuid();
  v_start timestamp := (CURRENT_DATE + 20)::timestamp;
  v_app text;
  v_other_app text;
  v_offer text;
  v_second_offer text;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

  INSERT INTO public."Organization" (id, name, "legalName") VALUES (v_org, 'Lifecycle', 'Lifecycle AB');
  INSERT INTO public."Brand" ("organizationId", name, slug, "legalDisplayName", "isPrimary")
  VALUES (v_org, 'Lifecycle', v_org, 'Lifecycle AB', true);
  INSERT INTO public."Property" (id, "organizationId", name, address, city)
  VALUES (v_org || '-property', v_org, 'Test', 'Testgatan 1', 'Teststad');
  INSERT INTO public."Unit" (id, "organizationId", "propertyId", "unitNumber", type, status,
    address, city, rent, deposit, "availableFrom")
  VALUES (v_unit, v_org, v_org || '-property', '1', 'OFFICE', 'PUBLISHED', 'Testgatan 1', 'Teststad', 5000, 1000, v_start);
  INSERT INTO public."Listing" (id, "organizationId", "unitId", title, slug, description, category, status, rent)
  VALUES (v_listing, v_org, v_unit, 'Testannons', v_listing, 'Testbeskrivning', 'COMMERCIAL', 'PUBLISHED', 5500),
         (v_alternate, v_org, v_unit, 'Annan annons', v_alternate, 'Testbeskrivning', 'COMMERCIAL', 'PUBLISHED', 5500);
  INSERT INTO auth.users (id, email) VALUES (v_auth, v_org || '@example.invalid');
  INSERT INTO public."Person" (id, "organizationId", "firstName", "lastName")
  VALUES (v_person, v_org, 'Test', 'Sökande'), (v_other_person, v_org, 'Andra', 'Sökande');
  INSERT INTO public."User" (id, "authUserId", "organizationId", "personId", email, "isActive")
  VALUES (v_org || '-user', v_auth, v_org, v_person, v_org || '@example.invalid', true);

  v_app := public.submit_rental_application(v_listing, v_person,
    jsonb_build_object('desiredMoveInDate', CURRENT_DATE + 1), 'first', 'first')->>'applicationId';
  BEGIN
    PERFORM public.submit_rental_application(v_alternate, v_person, '{}', 'duplicate', 'duplicate');
    RAISE EXCEPTION 'same_person_unit_duplicate_accepted';
  EXCEPTION WHEN unique_violation THEN
    IF SQLERRM <> 'active_application_exists' THEN RAISE; END IF;
  END;
  v_other_app := public.submit_rental_application(v_alternate, v_other_person, '{}', 'second', 'second')->>'applicationId';

  UPDATE public."Application" SET status = 'UNDER_REVIEW' WHERE id IN (v_app, v_other_app);
  v_offer := public.send_rental_offer(v_app, (CURRENT_TIMESTAMP + interval '1 day')::timestamp)->>'offerId';
  UPDATE public."Offer" SET "expiresAt" = CURRENT_TIMESTAMP - interval '1 minute' WHERE id = v_offer;
  v_offer := public.send_rental_offer(v_app, (CURRENT_TIMESTAMP + interval '1 day')::timestamp)->>'offerId';
  IF NOT EXISTS (SELECT 1 FROM public."Offer" WHERE "applicationId" = v_app AND status = 'EXPIRED') THEN
    RAISE EXCEPTION 'old_offer_not_expired';
  END IF;

  v_second_offer := public.send_rental_offer(v_other_app, (CURRENT_TIMESTAMP + interval '1 day')::timestamp)->>'offerId';

  INSERT INTO auth.users (id,email) VALUES(other_auth,v_other_person||'@example.invalid');
  INSERT INTO public."User"(id,"authUserId","organizationId","personId",email,"isActive")
    VALUES(v_other_person,other_auth,v_org,v_other_person,v_other_person||'@example.invalid',true);
  PERFORM public.accept_rental_offer(v_offer, v_person);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claim.sub',v_auth::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_auth)::text,true);
  SET LOCAL ROLE authenticated;
  result:=public.current_person_application_catalog_page(NULL,0,50)#>'{items,0,offers}';
  IF jsonb_array_length(result) IS DISTINCT FROM 2
    OR NOT EXISTS (SELECT FROM jsonb_array_elements(result) x WHERE x->>'status'='EXPIRED' AND x->>'respondedAt' IS NOT NULL)
    OR NOT EXISTS (SELECT FROM jsonb_array_elements(result) x WHERE x->>'status'='ACCEPTED' AND x->>'respondedAt' IS NOT NULL AND x->>'id'=v_offer)
  THEN RAISE EXCEPTION 'K111 explicit answer and automatic expiry not distinct'; END IF;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub',other_auth::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',other_auth)::text,true);
  SET LOCAL ROLE authenticated;
  result:=public.current_person_application_catalog_page(NULL,0,50)#>'{items,0,offers}';
  IF jsonb_array_length(result) IS DISTINCT FROM 1 OR result#>>'{0,status}' IS DISTINCT FROM 'WITHDRAWN'
    OR result#>>'{0,id}' IS DISTINCT FROM v_second_offer
    OR result#>>'{0,respondedAt}' IS NULL
    OR public.current_person_application_catalog_page(ARRAY['OFFER_SENT']::public."ApplicationStatus"[],0,50)->>'total' IS DISTINCT FROM '0'
  THEN RAISE EXCEPTION 'K111 competing offer not auto-withdrawn'; END IF;
  RESET ROLE;
END;
$test$;
ROLLBACK;
