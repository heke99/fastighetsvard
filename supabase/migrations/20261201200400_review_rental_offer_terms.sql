BEGIN;

CREATE FUNCTION public.rental_offer_terms(a public."Application", l public."Listing", u public."Unit")
RETURNS TABLE (rent numeric, "startsAt" timestamp)
LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT COALESCE((l).rent, (u).rent),
         GREATEST((CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date,
           (l)."moveInDate", (u)."availableFrom", (a)."desiredMoveInDate");
$function$;
REVOKE ALL ON FUNCTION public.rental_offer_terms(public."Application",public."Listing",public."Unit") FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rental_offer_terms(public."Application",public."Listing",public."Unit") TO service_role;

CREATE FUNCTION public.review_current_rental_offer(p_application_id text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT jsonb_build_object('applicationVersion', a.version, 'rent', terms.rent, 'startsAt', terms."startsAt")
  FROM public."Application" a
  JOIN public."Listing" l ON l.id = a."listingId" AND l."organizationId" = a."organizationId"
  JOIN public."Unit" u ON u.id = l."unitId" AND u."organizationId" = a."organizationId"
  CROSS JOIN LATERAL public.rental_offer_terms(a, l, u) terms
  WHERE a.id = p_application_id
    AND a."organizationId" = public.current_app_organization_id()
    AND public.app_has_property_permission('offers:create', u."propertyId");
$function$;

CREATE FUNCTION public.send_reviewed_rental_offer(
  p_application_id text,
  p_expires_at timestamp,
  p_expected_application_version integer,
  p_expected_rent numeric,
  p_expected_starts_at timestamp
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_unit_id text;
  v_review jsonb;
BEGIN
  SELECT u.id INTO v_unit_id
  FROM public."Application" a
  JOIN public."Listing" l ON l.id = a."listingId" AND l."organizationId" = a."organizationId"
  JOIN public."Unit" u ON u.id = l."unitId" AND u."organizationId" = a."organizationId"
  WHERE a.id = p_application_id
    AND a."organizationId" = public.current_app_organization_id()
    AND public.app_has_property_permission('offers:create', u."propertyId");
  IF NOT FOUND THEN RAISE EXCEPTION 'application_not_found' USING ERRCODE = 'P0002'; END IF;

  -- Same ordering as send_rental_offer and offer acceptance.
  PERFORM pg_advisory_xact_lock(hashtextextended('rental_offer_unit:' || v_unit_id, 0));
  PERFORM 1 FROM public."Application" WHERE id = p_application_id FOR UPDATE;
  PERFORM 1 FROM public."Listing" l JOIN public."Application" a ON a."listingId" = l.id
  WHERE a.id = p_application_id AND l."unitId" = v_unit_id FOR UPDATE OF l;
  IF NOT FOUND THEN RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = 'PT409'; END IF;
  PERFORM 1 FROM public."Unit" WHERE id = v_unit_id FOR UPDATE;

  v_review := public.review_current_rental_offer(p_application_id);
  IF v_review IS NULL THEN RAISE EXCEPTION 'application_not_found' USING ERRCODE = 'P0002'; END IF;
  IF (v_review->>'applicationVersion')::integer IS DISTINCT FROM p_expected_application_version
     OR (v_review->>'rent')::numeric IS DISTINCT FROM p_expected_rent
     OR (v_review->>'startsAt')::timestamp IS DISTINCT FROM p_expected_starts_at THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = 'PT409';
  END IF;
  RETURN public.send_rental_offer(p_application_id, p_expires_at, p_expected_application_version);
END;
$function$;

REVOKE ALL ON FUNCTION public.review_current_rental_offer(text), public.send_reviewed_rental_offer(text,timestamp,integer,numeric,timestamp) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.review_current_rental_offer(text), public.send_reviewed_rental_offer(text,timestamp,integer,numeric,timestamp) TO authenticated;

CREATE OR REPLACE FUNCTION public.send_rental_offer(
  p_application_id text,
  p_expires_at timestamp,
  p_expected_application_version integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_application public."Application"%ROWTYPE;
  v_listing public."Listing"%ROWTYPE;
  v_unit public."Unit"%ROWTYPE;
  v_unit_id text;
  v_start timestamp;
  v_rent numeric(12,2);
  v_person_id text;
  v_offer_id text := gen_random_uuid()::text;
  v_offer_version integer;
BEGIN
  IF p_expires_at <= CURRENT_TIMESTAMP THEN
    RAISE EXCEPTION 'offer_expiry_must_be_future' USING ERRCODE = '22007';
  END IF;

  SELECT l."unitId" INTO v_unit_id
  FROM public."Application" a
  JOIN public."Listing" l ON l."id" = a."listingId" AND l."organizationId" = a."organizationId"
  WHERE a."id" = p_application_id
    AND (auth.role() = 'service_role' OR a."organizationId" = public.current_app_organization_id());
  IF NOT FOUND THEN RAISE EXCEPTION 'application_not_found' USING ERRCODE = 'P0002'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rental_offer_unit:' || v_unit_id, 0));

  SELECT * INTO v_application
  FROM public."Application"
  WHERE "id" = p_application_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'application_not_found' USING ERRCODE = 'P0002'; END IF;
  IF auth.role() <> 'service_role'
     AND public.current_app_organization_id() IS DISTINCT FROM v_application."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;
  IF auth.role() <> 'service_role' AND NOT public.app_has_property_permission('offers:create', (
    SELECT u."propertyId" FROM public."Listing" l
    JOIN public."Unit" u ON u."id" = l."unitId"
    WHERE l."id" = v_application."listingId" AND u."organizationId" = v_application."organizationId"
  )) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF p_expected_application_version IS NOT NULL
     AND v_application."version" <> p_expected_application_version THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = 'PT409';
  END IF;
  SELECT * INTO v_listing FROM public."Listing"
  WHERE "id" = v_application."listingId" FOR UPDATE;
  IF NOT FOUND OR v_listing."unitId" IS DISTINCT FROM v_unit_id THEN
    RAISE EXCEPTION 'listing_not_found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_unit FROM public."Unit"
  WHERE "id" = v_unit_id AND "organizationId" = v_application."organizationId" FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unit_not_available' USING ERRCODE = 'P0001'; END IF;

  PERFORM public.expire_unsigned_rental_reservation(v_application."organizationId", v_unit_id);

  WITH expired AS (
    UPDATE public."Offer" o
    SET "status" = 'EXPIRED', "respondedAt" = CURRENT_TIMESTAMP, "version" = o."version" + 1
    FROM public."Listing" l
    WHERE l."id" = o."listingId" AND l."unitId" = v_unit_id
      AND o."organizationId" = v_application."organizationId" AND o."status" = 'SENT'
      AND (o."expiresAt" <= CURRENT_TIMESTAMP OR o."offeredStartDate" IS NULL)
    RETURNING o."applicationId"
  ), reopened AS (
    UPDATE public."Application" a
    SET "status" = 'UNDER_REVIEW', "version" = a."version" + 1
    WHERE a."id" IN (SELECT "applicationId" FROM expired) AND a."status" = 'OFFER_SENT'
    RETURNING a."id"
  )
  INSERT INTO public."ApplicationStatusEvent" ("applicationId", "fromStatus", "toStatus", "comment")
  SELECT "id", 'OFFER_SENT', 'UNDER_REVIEW', 'Erbjudandet gick ut eller hade inga sparade villkor' FROM reopened;

  SELECT * INTO STRICT v_application FROM public."Application" WHERE "id" = p_application_id;
  IF v_application."status" NOT IN ('QUALIFIED','UNDER_REVIEW','VIEWING_BOOKED','VIEWING_OFFERED') THEN
    RAISE EXCEPTION 'application_not_offerable' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public."Offer" o WHERE o."applicationId" = p_application_id AND o."status" = 'SENT'
  ) THEN RAISE EXCEPTION 'offer_already_open' USING ERRCODE = 'P0001'; END IF;
  IF v_listing."category" = 'SALE' THEN RAISE EXCEPTION 'unit_type_not_rentable' USING ERRCODE = '22023'; END IF;
  PERFORM public.contract_type_for_unit(v_unit."type");

  SELECT terms.rent, terms."startsAt" INTO v_rent, v_start
  FROM public.rental_offer_terms(v_application, v_listing, v_unit) terms;
  IF v_rent IS NULL OR v_rent <= 0 OR v_rent = 'NaN'::numeric THEN
    RAISE EXCEPTION 'listing_rent_required' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public."Reservation" r
    WHERE r."unitId" = v_listing."unitId" AND r."status" = 'ACTIVE'
  ) OR EXISTS (
    SELECT 1 FROM public."Contract" c
    WHERE c."unitId" = v_listing."unitId"
      AND c."status" IN ('SENT_FOR_SIGNING','PARTIALLY_SIGNED','SIGNED','ACTIVE')
      AND (c."endDate" IS NULL OR c."endDate"::date >= v_start::date)
  ) THEN
    RAISE EXCEPTION 'unit_not_available' USING ERRCODE = '23P01';
  END IF;

  SELECT am."personId" INTO v_person_id
  FROM public."ApplicationMember" am
  WHERE am."applicationId" = p_application_id AND am."role" = 'MAIN_APPLICANT'
  FOR UPDATE;
  IF v_person_id IS NULL THEN RAISE EXCEPTION 'main_applicant_missing' USING ERRCODE = 'P0002'; END IF;

  SELECT COALESCE(max(o."version"), 0) + 1 INTO v_offer_version
  FROM public."Offer" o WHERE o."applicationId" = p_application_id;

  INSERT INTO public."Offer" (
    "id", "organizationId", "listingId", "applicationId", "personId",
    "status", "expiresAt", "isInternalTransfer", "version",
    "offeredRent", "offeredStartDate", "offeredDeposit", "offeredNoticePeriodMonths"
  ) VALUES (
    v_offer_id, v_application."organizationId", v_application."listingId",
    p_application_id, v_person_id, 'SENT', p_expires_at,
    v_application."isInternalTransfer", v_offer_version,
    v_rent, v_start, v_unit."deposit", v_unit."noticePeriodMonths"
  );
  UPDATE public."Application"
  SET "status" = 'OFFER_SENT', "version" = "version" + 1
  WHERE "id" = p_application_id;
  INSERT INTO public."ApplicationStatusEvent" (
    "applicationId", "fromStatus", "toStatus", "comment", "changedByUserId"
  ) VALUES (
    p_application_id, v_application."status", 'OFFER_SENT',
    'Erbjudande skickat atomiskt', public.current_app_user_id()
  );
  UPDATE public."Unit" SET "status" = 'OFFER_SENT' WHERE "id" = v_listing."unitId";
  INSERT INTO public."Notification" (
    "organizationId", "personId", "eventType", "title", "body"
  ) VALUES (
    v_application."organizationId", v_person_id, 'offer_sent',
    'Du har fått ett erbjudande',
    'Du har fått ett bostadserbjudande. Svara före ' || to_char(p_expires_at, 'YYYY-MM-DD HH24:MI') || '.'
  );
  PERFORM public.enqueue_outbox_event(
    v_application."organizationId", 'offer.sent', 'offer', v_offer_id,
    v_person_id,
    jsonb_build_object('offerId', v_offer_id, 'applicationId', p_application_id,
      'listingId', v_application."listingId", 'expiresAt', p_expires_at),
    'offer.sent:' || v_offer_id
  );
  PERFORM public.write_audit_event(
    v_application."organizationId", 'offer_sent', 'offer', v_offer_id,
    NULL, jsonb_build_object('applicationId', p_application_id, 'personId', v_person_id,
      'expiresAt', p_expires_at, 'version', v_offer_version),
    'user', public.current_app_user_id()
  );
  RETURN jsonb_build_object(
    'offerId', v_offer_id, 'applicationId', p_application_id, 'personId', v_person_id,
    'status', 'SENT', 'expiresAt', p_expires_at, 'version', v_offer_version
  );
END;
$$;

COMMIT;
