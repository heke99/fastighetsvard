BEGIN;

ALTER TABLE public."Offer"
  ADD COLUMN "offeredRent" numeric(12,2),
  ADD COLUMN "offeredStartDate" timestamp(3),
  ADD COLUMN "offeredDeposit" numeric(12,2),
  ADD COLUMN "offeredNoticePeriodMonths" integer,
  ADD CONSTRAINT "Offer_frozen_terms" CHECK (
    ("offeredRent" IS NULL AND "offeredStartDate" IS NULL AND "offeredDeposit" IS NULL AND "offeredNoticePeriodMonths" IS NULL)
    OR ("offeredRent" IS NOT NULL AND "offeredRent" > 0 AND "offeredStartDate" IS NOT NULL AND "offeredNoticePeriodMonths" IS NOT NULL)
  );


CREATE FUNCTION public.expire_unsigned_rental_reservation(p_organization_id text, p_unit_id text)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_reservation_id text;
  v_contract_id text;
  v_offer_id text;
  v_session_id text;
  v_application_id text;
BEGIN
  -- Preserve signed evidence and any case with a live signing session.
  SELECT r."id", c."id", r."offerId", s."id"
  INTO v_reservation_id, v_contract_id, v_offer_id, v_session_id
  FROM public."Reservation" r
  JOIN public."Contract" c ON c."id" = r."contractId" AND c."organizationId" = r."organizationId"
  JOIN public."SigningSession" s ON s."contractId" = c."id" AND s."organizationId" = c."organizationId"
  WHERE r."organizationId" = p_organization_id AND r."unitId" = p_unit_id
    AND r."status" = 'ACTIVE' AND r."expiresAt" <= CURRENT_TIMESTAMP
    AND c."status" = 'SENT_FOR_SIGNING'
    AND s."status" = 'OPEN' AND s."expiresAt" <= CURRENT_TIMESTAMP
    AND NOT EXISTS (
      SELECT 1 FROM public."SigningSession" live
      WHERE live."contractId" = c."id" AND live."status" = 'OPEN' AND live."expiresAt" > CURRENT_TIMESTAMP
    )
    AND NOT EXISTS (
      SELECT 1 FROM public."ContractSignature" cs WHERE cs."contractId" = c."id"
    )
    AND NOT EXISTS (
      SELECT 1 FROM public."ContractParty" cp WHERE cp."contractId" = c."id" AND cp."signedAt" IS NOT NULL
    )
  ORDER BY s."expiresAt", s."id"
  LIMIT 1
  FOR UPDATE OF r, c, s SKIP LOCKED;
  IF NOT FOUND THEN RETURN; END IF;

  UPDATE public."SigningSession" SET "status" = 'EXPIRED' WHERE "id" = v_session_id;
  UPDATE public."Contract" SET "status" = 'RESCINDED', "version" = "version" + 1 WHERE "id" = v_contract_id;
  UPDATE public."Reservation" SET "status" = 'EXPIRED', "releasedAt" = CURRENT_TIMESTAMP WHERE "id" = v_reservation_id;
  UPDATE public."Offer" SET "status" = 'EXPIRED', "respondedAt" = CURRENT_TIMESTAMP, "version" = "version" + 1
  WHERE "id" = v_offer_id AND "contractId" = v_contract_id AND "status" = 'ACCEPTED'
  RETURNING "applicationId" INTO v_application_id;
  INSERT INTO public."ContractStatusEvent" ("contractId", "fromStatus", "toStatus", "comment")
  VALUES (v_contract_id, 'SENT_FOR_SIGNING', 'RESCINDED', 'Signeringsfristen gick ut utan signaturer');
  UPDATE public."Application" SET "status" = 'UNDER_REVIEW', "version" = "version" + 1
  WHERE "id" = v_application_id AND "organizationId" = p_organization_id AND "status" = 'CONTRACT_SENT';
  IF FOUND THEN
    INSERT INTO public."ApplicationStatusEvent" ("applicationId", "fromStatus", "toStatus", "comment")
    VALUES (v_application_id, 'CONTRACT_SENT', 'UNDER_REVIEW', 'Signeringsfristen gick ut utan signaturer');
  END IF;
  PERFORM public.write_audit_event(p_organization_id, 'unsigned_rental_reservation_expired',
    'contract', v_contract_id, jsonb_build_object('status', 'SENT_FOR_SIGNING'),
    jsonb_build_object('status', 'RESCINDED', 'reservationId', v_reservation_id));
END;
$function$;

REVOKE ALL ON FUNCTION public.expire_unsigned_rental_reservation(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_unsigned_rental_reservation(text,text) TO service_role;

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
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = '40001';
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

  v_rent := COALESCE(v_listing."rent", v_unit."rent");
  IF v_rent IS NULL OR v_rent <= 0 THEN
    RAISE EXCEPTION 'listing_rent_required' USING ERRCODE = 'P0001';
  END IF;
  v_start := GREATEST((CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date,
    v_listing."moveInDate", v_unit."availableFrom", v_application."desiredMoveInDate");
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

CREATE OR REPLACE FUNCTION public.accept_rental_offer(
  p_offer_id text,
  p_person_id text,
  p_start_date timestamp DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL,
  p_request_hash text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_offer public."Offer"%ROWTYPE;
  v_unit_id text;
  v_listing public."Listing"%ROWTYPE;
  v_unit public."Unit"%ROWTYPE;
  v_application public."Application"%ROWTYPE;
  v_contract_id text := gen_random_uuid()::text;
  v_reservation_id text := gen_random_uuid()::text;
  v_contract_number text;
  v_contract_type public."ContractType";
  v_sequence integer;
  v_start timestamp;
  v_version_id text := gen_random_uuid()::text;
  v_content jsonb;
  v_hash text;
  v_idempotency record;
  v_response jsonb;
  v_key text := COALESCE(NULLIF(p_idempotency_key,''), gen_random_uuid()::text);
  v_req_hash text := COALESCE(NULLIF(p_request_hash,''), encode(digest(convert_to(p_offer_id || ':' || p_person_id || ':accept', 'UTF8'), 'sha256'), 'hex'));
BEGIN
  IF auth.role() <> 'service_role' AND public.current_app_person_id() IS DISTINCT FROM p_person_id THEN
    RAISE EXCEPTION 'person_mismatch' USING ERRCODE = '42501';
  END IF;

  SELECT l."unitId" INTO v_unit_id
  FROM public."Offer" o JOIN public."Listing" l
    ON l."id" = o."listingId" AND l."organizationId" = o."organizationId"
  WHERE o."id" = p_offer_id AND o."personId" = p_person_id
    AND (auth.role() = 'service_role' OR o."organizationId" = public.current_app_organization_id());
  IF NOT FOUND THEN RAISE EXCEPTION 'offer_not_found' USING ERRCODE = 'P0002'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rental_offer_unit:' || v_unit_id, 0));

  SELECT * INTO v_offer FROM public."Offer" WHERE "id" = p_offer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'offer_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_offer."personId" <> p_person_id THEN RAISE EXCEPTION 'offer_person_mismatch' USING ERRCODE = '42501'; END IF;
  IF auth.role() <> 'service_role' AND public.current_app_organization_id() IS DISTINCT FROM v_offer."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_idempotency FROM public.claim_idempotent_operation(
    v_offer."organizationId", 'person', p_person_id, 'accept_rental_offer', v_key, v_req_hash, 120
  );
  IF v_idempotency."isReplay" THEN RETURN v_idempotency."responseBody"; END IF;

  IF v_offer."status" <> 'SENT' THEN RAISE EXCEPTION 'offer_not_open' USING ERRCODE = 'P0001'; END IF;
  IF v_offer."expiresAt" <= CURRENT_TIMESTAMP THEN RAISE EXCEPTION 'offer_expired' USING ERRCODE = 'P0001'; END IF;

  SELECT * INTO v_listing FROM public."Listing" WHERE "id" = v_offer."listingId" FOR UPDATE;
  IF NOT FOUND OR v_listing."unitId" IS DISTINCT FROM v_unit_id THEN
    RAISE EXCEPTION 'offer_not_open' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_unit FROM public."Unit" WHERE "id" = v_listing."unitId" FOR UPDATE;
  SELECT * INTO v_application FROM public."Application" WHERE "id" = v_offer."applicationId" FOR UPDATE;

  IF v_listing."category" = 'SALE' THEN
    RAISE EXCEPTION 'unit_type_not_rentable' USING ERRCODE = '22023';
  END IF;
  v_contract_type := public.contract_type_for_unit(v_unit."type");

  IF v_offer."offeredStartDate" IS NULL OR v_offer."offeredRent" IS NULL OR v_offer."offeredNoticePeriodMonths" IS NULL THEN
    RAISE EXCEPTION 'offer_terms_unavailable' USING ERRCODE = 'P0001';
  END IF;
  IF v_offer."offeredStartDate" < GREATEST(v_listing."moveInDate", v_unit."availableFrom")
     OR (p_start_date IS NOT NULL AND p_start_date <> v_offer."offeredStartDate") THEN
    RAISE EXCEPTION 'offer_start_date_conflict' USING ERRCODE = 'P0001';
  END IF;
  v_start := v_offer."offeredStartDate";

  IF EXISTS (
    SELECT 1 FROM public."Reservation"
    WHERE "unitId" = v_unit."id" AND "status" = 'ACTIVE'
  ) THEN RAISE EXCEPTION 'unit_already_reserved' USING ERRCODE = '23P01'; END IF;
  IF EXISTS (
    SELECT 1 FROM public."Contract"
    WHERE "unitId" = v_unit."id" AND "status" IN ('SENT_FOR_SIGNING','PARTIALLY_SIGNED','SIGNED','ACTIVE')
      AND ("endDate" IS NULL OR "endDate"::date >= v_start::date)
  ) THEN RAISE EXCEPTION 'unit_has_binding_contract' USING ERRCODE = '23P01'; END IF;

  INSERT INTO public."Counter" ("organizationId", "key", "value")
  VALUES (v_offer."organizationId", 'contract', 1)
  ON CONFLICT ("organizationId", "key") DO UPDATE SET "value" = public."Counter"."value" + 1
  RETURNING "value" INTO v_sequence;

  v_contract_number := 'HK-' || to_char(CURRENT_DATE, 'YYYY') || '-' || lpad(v_sequence::text, 6, '0');
  v_content := jsonb_build_object(
    'contractNumber', v_contract_number,
    'unitId', v_unit."id",
    'rent', v_offer."offeredRent",
    'startDate', v_start,
    'deposit', v_offer."offeredDeposit",
    'noticePeriodMonths', v_offer."offeredNoticePeriodMonths",
    'contractType', v_contract_type,
    'offerId', v_offer."id"
  );
  v_hash := encode(digest(convert_to(v_content::text, 'UTF8'), 'sha256'), 'hex');

  INSERT INTO public."Contract" (
    "id", "organizationId", "unitId", "contractNumber", "type", "status",
    "startDate", "noticePeriodMonths", "rent", "deposit"
  ) VALUES (
    v_contract_id, v_offer."organizationId", v_unit."id", v_contract_number,
    v_contract_type,
    'SENT_FOR_SIGNING', v_start, v_offer."offeredNoticePeriodMonths",
    v_offer."offeredRent", v_offer."offeredDeposit"
  );

  INSERT INTO public."ContractParty" ("contractId", "personId", "role")
  SELECT v_contract_id, am."personId",
    CASE WHEN am."role" = 'MAIN_APPLICANT' THEN 'TENANT'::public."ContractPartyRole" ELSE 'CO_TENANT'::public."ContractPartyRole" END
  FROM public."ApplicationMember" am
  WHERE am."applicationId" = v_application."id"
    AND am."role" IN ('MAIN_APPLICANT','CO_APPLICANT');

  INSERT INTO public."ContractVersion" (
    "id", "contractId", "versionNumber", "content", "documentHash", "createdByUserId"
  ) VALUES (v_version_id, v_contract_id, 1, v_content, v_hash, public.current_app_user_id());

  INSERT INTO public."SigningSession" (
    "organizationId", "contractId", "contractVersionId", "expiresAt"
  ) VALUES (v_offer."organizationId", v_contract_id, v_version_id, CURRENT_TIMESTAMP + INTERVAL '14 days');

  INSERT INTO public."ContractStatusEvent" ("contractId", "toStatus", "comment", "changedByUserId")
  VALUES (v_contract_id, 'SENT_FOR_SIGNING', 'Skapat atomiskt från accepterat erbjudande', public.current_app_user_id());

  INSERT INTO public."Reservation" (
    "id", "organizationId", "unitId", "listingId", "offerId", "contractId", "expiresAt"
  ) VALUES (
    v_reservation_id, v_offer."organizationId", v_unit."id", v_listing."id", v_offer."id", v_contract_id,
    CURRENT_TIMESTAMP + INTERVAL '14 days'
  );

  UPDATE public."Offer"
  SET "status" = 'ACCEPTED', "respondedAt" = CURRENT_TIMESTAMP, "contractId" = v_contract_id,
      "version" = "version" + 1
  WHERE "id" = v_offer."id";

  WITH withdrawn AS (
    UPDATE public."Offer" o
    SET "status" = 'WITHDRAWN', "respondedAt" = CURRENT_TIMESTAMP, "version" = o."version" + 1
    FROM public."Listing" l
    WHERE l."id" = o."listingId" AND l."unitId" = v_unit_id
      AND o."organizationId" = v_offer."organizationId" AND o."id" <> v_offer."id" AND o."status" = 'SENT'
    RETURNING o."applicationId"
  ), reopened AS (
    UPDATE public."Application" a
    SET "status" = 'UNDER_REVIEW', "version" = a."version" + 1
    WHERE a."id" IN (SELECT "applicationId" FROM withdrawn)
      AND a."id" <> v_application."id" AND a."status" = 'OFFER_SENT'
    RETURNING a."id"
  )
  INSERT INTO public."ApplicationStatusEvent" ("applicationId", "fromStatus", "toStatus", "comment")
  SELECT "id", 'OFFER_SENT', 'UNDER_REVIEW', 'Ett annat erbjudande för objektet accepterades' FROM reopened;

  UPDATE public."Application"
  SET "status" = 'CONTRACT_SENT', "version" = "version" + 1
  WHERE "id" = v_application."id";

  INSERT INTO public."ApplicationStatusEvent" ("applicationId", "fromStatus", "toStatus", "comment")
  VALUES (v_application."id", v_application."status", 'CONTRACT_SENT', 'Erbjudande accepterat och avtal skapat');

  UPDATE public."Unit" SET "status" = 'CONTRACT_SENT' WHERE "id" = v_unit."id";

  INSERT INTO public."Notification" ("organizationId", "personId", "eventType", "title", "body")
  VALUES (v_offer."organizationId", p_person_id, 'contract_sent', 'Avtal att signera',
    'Avtal ' || v_contract_number || ' är skickat till dig för signering.');

  PERFORM public.enqueue_outbox_event(
    v_offer."organizationId", 'offer.accepted', 'offer', v_offer."id", p_person_id,
    jsonb_build_object('offerId', v_offer."id", 'contractId', v_contract_id, 'reservationId', v_reservation_id),
    'offer.accepted:' || v_offer."id"
  );
  PERFORM public.write_audit_event(
    v_offer."organizationId", 'offer_accepted', 'offer', v_offer."id",
    jsonb_build_object('status', v_offer."status"),
    jsonb_build_object('status', 'ACCEPTED', 'contractId', v_contract_id, 'reservationId', v_reservation_id,
      'internalTransferPending', v_offer."isInternalTransfer"),
    'person', p_person_id, v_key
  );

  v_response := jsonb_build_object(
    'offerId', v_offer."id", 'status', 'ACCEPTED', 'contractId', v_contract_id,
    'contractNumber', v_contract_number, 'reservationId', v_reservation_id,
    'terminationId', NULL, 'internalTransferPending', v_offer."isInternalTransfer"
  );
  PERFORM public.complete_idempotent_operation(v_idempotency."recordId", 200, v_response);
  RETURN v_response;
END;
$$;

CREATE OR REPLACE FUNCTION public.decline_rental_offer(
  p_offer_id text,
  p_person_id text,
  p_idempotency_key text DEFAULT NULL,
  p_request_hash text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_offer public."Offer"%ROWTYPE;
  v_unit_id text;
  v_idempotency record;
  v_response jsonb;
  v_key text := COALESCE(NULLIF(p_idempotency_key,''), gen_random_uuid()::text);
  v_req_hash text := COALESCE(NULLIF(p_request_hash,''), encode(digest(convert_to(p_offer_id || ':' || p_person_id || ':decline', 'UTF8'), 'sha256'), 'hex'));
BEGIN
  IF auth.role() <> 'service_role' AND public.current_app_person_id() IS DISTINCT FROM p_person_id THEN
    RAISE EXCEPTION 'person_mismatch' USING ERRCODE = '42501';
  END IF;
  SELECT l."unitId" INTO v_unit_id
  FROM public."Offer" o JOIN public."Listing" l
    ON l."id" = o."listingId" AND l."organizationId" = o."organizationId"
  WHERE o."id" = p_offer_id AND o."personId" = p_person_id
    AND (auth.role() = 'service_role' OR o."organizationId" = public.current_app_organization_id());
  IF NOT FOUND THEN RAISE EXCEPTION 'offer_not_found' USING ERRCODE = 'P0002'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rental_offer_unit:' || v_unit_id, 0));

  SELECT * INTO v_offer FROM public."Offer" WHERE "id" = p_offer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'offer_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_offer."personId" <> p_person_id THEN RAISE EXCEPTION 'offer_person_mismatch' USING ERRCODE = '42501'; END IF;
  IF auth.role() <> 'service_role' AND public.current_app_organization_id() IS DISTINCT FROM v_offer."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_idempotency FROM public.claim_idempotent_operation(
    v_offer."organizationId", 'person', p_person_id, 'decline_rental_offer', v_key, v_req_hash, 120
  );
  IF v_idempotency."isReplay" THEN RETURN v_idempotency."responseBody"; END IF;
  IF v_offer."status" <> 'SENT' THEN RAISE EXCEPTION 'offer_not_open' USING ERRCODE = 'P0001'; END IF;

  IF v_offer."expiresAt" <= CURRENT_TIMESTAMP THEN RAISE EXCEPTION 'offer_expired' USING ERRCODE = 'P0001'; END IF;
  UPDATE public."Offer" SET "status" = 'DECLINED', "respondedAt" = CURRENT_TIMESTAMP, "version" = "version" + 1
  WHERE "id" = p_offer_id;
  UPDATE public."Application" SET "status" = 'DECLINED', "version" = "version" + 1
  WHERE "id" = v_offer."applicationId";
  INSERT INTO public."ApplicationStatusEvent" ("applicationId", "fromStatus", "toStatus", "comment")
  VALUES (v_offer."applicationId", 'OFFER_SENT', 'DECLINED', 'Erbjudande avböjt');

  IF NOT EXISTS (SELECT 1 FROM public."Reservation" WHERE "unitId" = v_unit_id AND "status" = 'ACTIVE')
     AND NOT EXISTS (SELECT 1 FROM public."Contract" WHERE "unitId" = v_unit_id AND "status" IN ('SENT_FOR_SIGNING','PARTIALLY_SIGNED','SIGNED','ACTIVE'))
     AND NOT EXISTS (SELECT 1 FROM public."Offer" o JOIN public."Listing" l ON l."id" = o."listingId"
                     WHERE l."unitId" = v_unit_id AND o."status" IN ('SENT','ACCEPTED')) THEN
    UPDATE public."Unit" SET "status" = 'PUBLISHED' WHERE "id" = v_unit_id;
  END IF;

  PERFORM public.write_audit_event(v_offer."organizationId", 'offer_declined', 'offer', p_offer_id,
    jsonb_build_object('status', 'SENT'), jsonb_build_object('status', 'DECLINED'), 'person', p_person_id, v_key);
  v_response := jsonb_build_object('offerId', p_offer_id, 'status', 'DECLINED');
  PERFORM public.complete_idempotent_operation(v_idempotency."recordId", 200, v_response);
  RETURN v_response;
END;
$$;

CREATE OR REPLACE FUNCTION public.current_person_application_catalog(
  p_statuses public."ApplicationStatus"[] DEFAULT NULL,
  p_limit integer DEFAULT 100
)
RETURNS TABLE ("payload" jsonb)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  SELECT jsonb_build_object(
    'id', a."id",
    'status', a."status",
    'submittedAt', a."submittedAt",
    'isInternalTransfer', a."isInternalTransfer",
    'createdAt', a."createdAt",
    'listing', jsonb_build_object(
      'id', l."id",
      'slug', l."slug",
      'title', l."title",
      'unit', jsonb_build_object(
        'address', u."address",
        'city', u."city"
      )
    ),
    'members', jsonb_build_array(
      jsonb_build_object(
        'personId', mine."personId",
        'role', mine."role"
      )
    ),
    'offers', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', o."id",
          'personId', o."personId",
          'status', o."status",
          'expiresAt', o."expiresAt",
          'respondedAt', o."respondedAt",
          'offeredRent', o."offeredRent",
          'offeredStartDate', o."offeredStartDate",
          'offeredDeposit', o."offeredDeposit",
          'offeredNoticePeriodMonths', o."offeredNoticePeriodMonths"
        )
        ORDER BY o."createdAt" DESC, o."id"
      )
      FROM public."Offer" o
      WHERE o."applicationId" = a."id"
        AND o."personId" = public.current_app_person_id()
    ), '[]'::jsonb)
  )
  FROM public."Application" a
  JOIN public."ApplicationMember" mine
    ON mine."applicationId" = a."id"
    AND mine."personId" = public.current_app_person_id()
  JOIN public."Listing" l ON l."id" = a."listingId"
  JOIN public."Unit" u ON u."id" = l."unitId"
  WHERE p_statuses IS NULL OR a."status" = ANY(p_statuses)
  ORDER BY a."createdAt" DESC, a."id"
  LIMIT LEAST(GREATEST(p_limit, 1), 200)
$function$;

CREATE OR REPLACE FUNCTION public.withdraw_rental_application(
  p_application_id text,
  p_person_id text,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_app public."Application"%ROWTYPE;
BEGIN
  IF auth.role() <> 'service_role' AND public.current_app_person_id() IS DISTINCT FROM p_person_id THEN
    RAISE EXCEPTION 'person_mismatch' USING ERRCODE = '42501';
  END IF;
  SELECT a.* INTO v_app
  FROM public."Application" a
  WHERE a."id" = p_application_id
    AND EXISTS (
      SELECT 1 FROM public."ApplicationMember" am
      WHERE am."applicationId" = a."id" AND am."personId" = p_person_id
    )
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'application_not_found' USING ERRCODE = 'P0002'; END IF;
  IF auth.role() <> 'service_role' AND public.current_app_organization_id() IS DISTINCT FROM v_app."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;
  IF v_app."status" IN ('CLOSED','WITHDRAWN','ACCEPTED','CONTRACT_SENT','CONTRACT_SIGNED') THEN
    RAISE EXCEPTION 'application_cannot_be_withdrawn' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public."Offer" o
    WHERE o."applicationId" = p_application_id
      AND o."status" = 'SENT' AND o."expiresAt" > CURRENT_TIMESTAMP
  ) THEN
    RAISE EXCEPTION 'application_has_active_offer' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public."Application"
  SET "status" = 'WITHDRAWN', "closedAt" = CURRENT_TIMESTAMP, "version" = "version" + 1
  WHERE "id" = p_application_id;
  INSERT INTO public."ApplicationStatusEvent" ("applicationId", "fromStatus", "toStatus", "comment")
  VALUES (p_application_id, v_app."status", 'WITHDRAWN', p_reason);
  PERFORM public.write_audit_event(v_app."organizationId", 'application_withdrawn', 'application', p_application_id,
    jsonb_build_object('status', v_app."status"), jsonb_build_object('status', 'WITHDRAWN'), 'person', p_person_id);
  RETURN jsonb_build_object('applicationId', p_application_id, 'status', 'WITHDRAWN');
END;
$$;

CREATE OR REPLACE FUNCTION public.current_person_application_detail(p_application_id text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  SELECT jsonb_build_object(
    'id', a."id",
    'status', a."status",
    'title', COALESCE(s."snapshot" #>> '{listing,title}', l."title"),
    'submittedAt', a."submittedAt",
    'address', u."address",
    'city', u."city",
    'canWithdraw', a."status" NOT IN ('CLOSED','WITHDRAWN','ACCEPTED','CONTRACT_SENT','CONTRACT_SIGNED')
      AND NOT EXISTS (
        SELECT 1 FROM public."Offer" o
        WHERE o."applicationId" = a."id" AND o."status" = 'SENT' AND o."expiresAt" > CURRENT_TIMESTAMP
      ),
    'supplementRequest', CASE WHEN mine."role" = 'MAIN_APPLICANT' THEN (
      SELECT e."comment" FROM public."ApplicationStatusEvent" e
      WHERE e."applicationId" = a."id" AND e."toStatus" = 'NEEDS_SUPPLEMENT'
      ORDER BY e."createdAt" DESC, e."id" DESC LIMIT 1
    ) END,
    'answers', CASE WHEN mine."role" = 'MAIN_APPLICANT'
      THEN s."snapshot" -> 'submittedPayload'
      ELSE NULL END
  )
  FROM public."Application" a
  JOIN public."ApplicationMember" mine
    ON mine."applicationId" = a."id" AND mine."personId" = public.current_app_person_id()
  JOIN public."Listing" l ON l."id" = a."listingId"
  JOIN public."Unit" u ON u."id" = l."unitId"
  LEFT JOIN public."ApplicationSnapshot" s ON s."applicationId" = a."id"
  WHERE a."id" = p_application_id AND a."organizationId" = public.current_app_organization_id()
  ORDER BY CASE WHEN mine."role" = 'MAIN_APPLICANT' THEN 0 ELSE 1 END
  LIMIT 1
$function$;

COMMIT;
