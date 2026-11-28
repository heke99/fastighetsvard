BEGIN;

-- Forward-only remediation of identity, lifecycle, and financial integrity.
-- CREATE OR REPLACE preserves existing grants; no historical data is rewritten.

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
      WHERE am."applicationId" = a."id" AND am."personId" = p_person_id AND am."role" = 'MAIN_APPLICANT'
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
  SELECT * INTO v_unit FROM public."Unit" WHERE "id" = v_listing."unitId" AND "organizationId" = v_offer."organizationId" FOR UPDATE;
  IF NOT FOUND OR v_unit."status" IN ('SOLD','RENOVATING','BLOCKED','NOT_RENTABLE','ARCHIVED') THEN
    RAISE EXCEPTION 'unit_not_available' USING ERRCODE = '23P01';
  END IF;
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

CREATE OR REPLACE FUNCTION public.request_contract_termination(
  p_contract_id text,
  p_person_id text,
  p_desired_move_out_date timestamp,
  p_reason text DEFAULT NULL,
  p_is_internal_transfer boolean DEFAULT false,
  p_new_contract_id text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL,
  p_request_hash text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_contract public."Contract"%ROWTYPE;
  v_earliest timestamp;
  v_effective timestamp;
  v_id text := gen_random_uuid()::text;
  v_idempotency record;
  v_response jsonb;
  v_key text := COALESCE(NULLIF(p_idempotency_key,''), gen_random_uuid()::text);
  v_req_hash text := COALESCE(NULLIF(p_request_hash,''), encode(digest(convert_to(
    p_contract_id || ':' || p_person_id || ':' || p_desired_move_out_date::text || ':' || COALESCE(p_reason,''), 'UTF8'), 'sha256'), 'hex'));
BEGIN
  IF auth.role() <> 'service_role' AND public.current_app_person_id() IS DISTINCT FROM p_person_id THEN
    RAISE EXCEPTION 'person_mismatch' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_contract FROM public."Contract" WHERE "id" = p_contract_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'contract_not_found' USING ERRCODE = 'P0002'; END IF;
  IF auth.role() <> 'service_role' AND public.current_app_organization_id() IS DISTINCT FROM v_contract."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."ContractParty" WHERE "contractId" = p_contract_id
                 AND "personId" = p_person_id AND "role" IN ('TENANT','CO_TENANT')) THEN
    RAISE EXCEPTION 'not_contract_party' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_idempotency FROM public.claim_idempotent_operation(
    v_contract."organizationId", 'person', p_person_id, 'request_contract_termination', v_key, v_req_hash, 120
  );
  IF v_idempotency."isReplay" THEN RETURN v_idempotency."responseBody"; END IF;

  IF v_contract."status" <> 'ACTIVE' THEN RAISE EXCEPTION 'contract_not_active' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM public."Termination" WHERE "contractId" = p_contract_id
             AND "status" IN ('REQUESTED','CONFIRMED','INSPECTION_BOOKED')) THEN
    RAISE EXCEPTION 'termination_already_open' USING ERRCODE = '23505';
  END IF;
  v_earliest := (date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm') + make_interval(months => v_contract."noticePeriodMonths" + 1) - INTERVAL '1 day')::timestamp;
  v_effective := GREATEST(p_desired_move_out_date, v_earliest);
  INSERT INTO public."Termination" (
    "id", "organizationId", "contractId", "requestedByPersonId", "desiredMoveOutDate",
    "earliestEndDate", "effectiveEndDate", "status", "reason", "isInternalTransfer", "newContractId"
  ) VALUES (
    v_id, v_contract."organizationId", p_contract_id, p_person_id, p_desired_move_out_date,
    v_earliest, v_effective, 'REQUESTED', p_reason, p_is_internal_transfer, p_new_contract_id
  );
  UPDATE public."Contract"
  SET "terminationEffectiveDate" = v_effective, "version" = "version" + 1
  WHERE "id" = p_contract_id;
  -- Operational holds remain authoritative independently of a termination.
  UPDATE public."Unit" SET "status" = 'UPCOMING', "availableFrom" = v_effective
  WHERE "id" = v_contract."unitId" AND "organizationId" = v_contract."organizationId"
    AND "status" IN ('RENTED','UPCOMING');
  INSERT INTO public."MoveOutCase" ("organizationId", "contractId", "terminationId", "unitId")
  VALUES (v_contract."organizationId", p_contract_id, v_id, v_contract."unitId");
  PERFORM public.write_audit_event(v_contract."organizationId", 'termination_requested', 'termination', v_id,
    NULL, jsonb_build_object('contractId', p_contract_id, 'effectiveEndDate', v_effective,
      'contractRemainsActive', true, 'isInternalTransfer', p_is_internal_transfer), 'person', p_person_id, v_key);
  v_response := jsonb_build_object('terminationId', v_id, 'status', 'REQUESTED',
    'effectiveEndDate', v_effective, 'contractStatus', 'ACTIVE');
  PERFORM public.complete_idempotent_operation(v_idempotency."recordId", 201, v_response);
  RETURN v_response;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_contract_termination(
  p_termination_id text,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_termination public."Termination"%ROWTYPE;
  v_contract public."Contract"%ROWTYPE;
BEGIN
  SELECT * INTO v_termination FROM public."Termination" WHERE "id" = p_termination_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'termination_not_found' USING ERRCODE = 'P0002'; END IF;
  IF auth.role() <> 'service_role' AND public.current_app_organization_id() IS DISTINCT FROM v_termination."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;
  IF auth.role() <> 'service_role'
     AND public.current_app_person_id() IS DISTINCT FROM v_termination."requestedByPersonId"
     AND NOT public.app_has_permission('contracts:update') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF v_termination."status" NOT IN ('REQUESTED','CONFIRMED') THEN RAISE EXCEPTION 'termination_cannot_cancel' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO v_contract FROM public."Contract" WHERE "id" = v_termination."contractId" FOR UPDATE;
  UPDATE public."Termination" SET "status" = 'CANCELLED', "version" = "version" + 1 WHERE "id" = p_termination_id;
  UPDATE public."Contract" SET "terminationEffectiveDate" = NULL, "version" = "version" + 1 WHERE "id" = v_contract."id";
  UPDATE public."Unit" SET "status" = 'RENTED', "availableFrom" = NULL
  WHERE "id" = v_contract."unitId" AND "organizationId" = v_contract."organizationId"
    AND v_contract."status" = 'ACTIVE' AND "status" = 'UPCOMING'
    AND "availableFrom" IS NOT DISTINCT FROM v_termination."effectiveEndDate"
    AND public.rental_period_is_current(v_contract."startDate", v_contract."endDate", NULL);
  UPDATE public."MoveOutCase" SET "status" = 'CANCELLED' WHERE "terminationId" = p_termination_id;
  PERFORM public.write_audit_event(v_termination."organizationId", 'termination_cancelled', 'termination', p_termination_id,
    jsonb_build_object('status', v_termination."status"), jsonb_build_object('status', 'CANCELLED', 'reason', p_reason));
  RETURN jsonb_build_object('terminationId', p_termination_id, 'status', 'CANCELLED', 'contractStatus', v_contract."status");
END;
$$;

CREATE OR REPLACE FUNCTION public.register_existing_tenant(
  p_organization_id text,
  p_unit_id text,
  p_first_name text,
  p_last_name text,
  p_email text,
  p_phone text,
  p_personal_number text,
  p_address text,
  p_postal_code text,
  p_city text,
  p_contract_number text,
  p_contract_start_date timestamp without time zone,
  p_contract_end_date timestamp without time zone,
  p_rent numeric,
  p_deposit numeric,
  p_notice_period_months integer,
  p_invoice_reference text,
  p_external_system text,
  p_external_customer_id text,
  p_external_contract_id text,
  p_actor_user_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $function$
DECLARE
  v_unit public."Unit"%ROWTYPE;
  v_person public."Person"%ROWTYPE;
  v_person_id text;
  v_match jsonb;
  v_person_created boolean := false;
  v_contract_id text := gen_random_uuid()::text;
  v_contract_number text := NULLIF(trim(p_contract_number), '');
  v_counter integer;
  v_email text := NULLIF(lower(trim(p_email)), '');
  v_personal_number text := NULLIF(regexp_replace(COALESCE(p_personal_number, ''), '[^0-9]', '', 'g'), '');
  v_contract_type public."ContractType";
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'service_role_required'; END IF;
  SELECT * INTO v_unit
  FROM public."Unit"
  WHERE "id" = p_unit_id AND "organizationId" = p_organization_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unit_not_found'; END IF;
  IF p_contract_start_date IS NULL OR p_contract_end_date < p_contract_start_date THEN
    RAISE EXCEPTION 'invalid_contract_period' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public."Contract" c
    WHERE c."unitId" = p_unit_id
      AND c."status" IN ('ACTIVE','SIGNED','SENT_FOR_SIGNING','PARTIALLY_SIGNED')
      AND (c."endDate" IS NULL OR c."endDate"::date >= p_contract_start_date::date)
      AND (p_contract_end_date IS NULL OR c."startDate"::date <= p_contract_end_date::date)
  ) THEN RAISE EXCEPTION 'unit_has_binding_contract'; END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tenant-import:' || p_organization_id, 0));
  PERFORM 1 FROM public."Person"
  WHERE "organizationId" = p_organization_id AND (
    lower(trim("email")) = v_email
    OR NULLIF(regexp_replace(COALESCE("personalNumber", ''), '[^0-9]', '', 'g'), '') = v_personal_number
  )
  ORDER BY "id"
  FOR UPDATE;

  v_match := public.resolve_tenant_import_identity(p_organization_id, v_email, v_personal_number);
  IF v_match IS NOT NULL THEN
    SELECT * INTO v_person
    FROM public."Person"
    WHERE "organizationId" = p_organization_id AND "id" = v_match->>'id'
    FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'tenant_identity_changed'; END IF;
  END IF;

  IF v_person."id" IS NULL THEN
    v_person_id := gen_random_uuid()::text;
    INSERT INTO public."Person" (
      "id", "organizationId", "firstName", "lastName", "email", "phone",
      "personalNumber", "address", "postalCode", "city"
    ) VALUES (
      v_person_id, p_organization_id, trim(p_first_name), trim(p_last_name),
      v_email, NULLIF(trim(p_phone), ''), v_personal_number,
      NULLIF(trim(p_address), ''), NULLIF(trim(p_postal_code), ''),
      NULLIF(trim(p_city), '')
    )
    RETURNING * INTO v_person;
    v_person_created := true;
  ELSE
    v_person_id := v_person."id";
    UPDATE public."Person"
    SET "phone" = COALESCE("phone", NULLIF(trim(p_phone), '')),
        "address" = COALESCE("address", NULLIF(trim(p_address), '')),
        "postalCode" = COALESCE("postalCode", NULLIF(trim(p_postal_code), '')),
        "city" = COALESCE("city", NULLIF(trim(p_city), '')),
        "personalNumber" = COALESCE("personalNumber", v_personal_number)
    WHERE "id" = v_person_id
    RETURNING * INTO v_person;
  END IF;

  INSERT INTO public."PersonRole" ("personId", "role")
  VALUES (v_person_id, 'TENANT')
  ON CONFLICT ("personId", "role") DO NOTHING;

  IF v_contract_number IS NULL THEN
    INSERT INTO public."Counter" ("organizationId", "key", "value")
    VALUES (p_organization_id, 'contract', 1)
    ON CONFLICT ("organizationId", "key")
    DO UPDATE SET "value" = public."Counter"."value" + 1
    RETURNING "value" INTO v_counter;
    v_contract_number := 'HK-' || extract(year FROM CURRENT_DATE)::integer || '-' || v_counter;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public."Contract"
    WHERE "organizationId" = p_organization_id AND "contractNumber" = v_contract_number
  ) THEN RAISE EXCEPTION 'contract_number_exists'; END IF;

  v_contract_type := public.contract_type_for_unit(v_unit."type");
  INSERT INTO public."Contract" (
    "id", "organizationId", "unitId", "contractNumber", "type", "status",
    "startDate", "endDate", "noticePeriodMonths", "rent", "deposit",
    "invoiceReference", "isImported", "activatedAt"
  ) VALUES (
    v_contract_id, p_organization_id, p_unit_id, v_contract_number,
    v_contract_type, 'ACTIVE', p_contract_start_date, p_contract_end_date,
    COALESCE(p_notice_period_months, 3), p_rent, p_deposit,
    p_invoice_reference, true, p_contract_start_date
  );
  INSERT INTO public."ContractParty" (
    "contractId", "personId", "role", "signedAt", "signatureMethod"
  ) VALUES (
    v_contract_id, v_person_id, 'TENANT', p_contract_start_date, 'manual'
  );
  INSERT INTO public."ContractVersion" (
    "contractId", "versionNumber", "content", "createdByUserId"
  ) VALUES (
    v_contract_id, 1,
    jsonb_build_object(
      'rent', p_rent,
      'startDate', p_contract_start_date,
      'imported', true
    ),
    p_actor_user_id
  );
  INSERT INTO public."ContractStatusEvent" (
    "contractId", "toStatus", "comment", "changedByUserId"
  ) VALUES (
    v_contract_id, 'ACTIVE', 'Importerat befintligt avtal', p_actor_user_id
  );
  IF public.rental_period_is_current(p_contract_start_date, p_contract_end_date, NULL) THEN
    UPDATE public."Unit" SET "status" = 'RENTED' WHERE "id" = p_unit_id
      AND "status" NOT IN ('SOLD','RENOVATING','BLOCKED','NOT_RENTABLE','ARCHIVED');
  END IF;

  IF p_external_system IS NOT NULL AND p_external_customer_id IS NOT NULL THEN
    INSERT INTO public."ExternalReference" (
      "organizationId", "externalSystem", "entityType", "externalId", "personId"
    ) VALUES (
      p_organization_id, p_external_system, 'customer', p_external_customer_id, v_person_id
    )
    ON CONFLICT ("organizationId", "externalSystem", "entityType", "externalId")
    DO UPDATE SET "personId" = EXCLUDED."personId", "updatedAt" = CURRENT_TIMESTAMP
    WHERE "ExternalReference"."personId" IS NULL OR "ExternalReference"."personId" = EXCLUDED."personId";
    IF NOT FOUND THEN RAISE EXCEPTION 'external_customer_reference_conflict' USING ERRCODE = '23514'; END IF;
  END IF;
  IF p_external_system IS NOT NULL AND p_external_contract_id IS NOT NULL THEN
    INSERT INTO public."ExternalReference" (
      "organizationId", "externalSystem", "entityType", "externalId", "contractId"
    ) VALUES (
      p_organization_id, p_external_system, 'contract', p_external_contract_id, v_contract_id
    )
    ON CONFLICT ("organizationId", "externalSystem", "entityType", "externalId")
    DO UPDATE SET "contractId" = EXCLUDED."contractId", "updatedAt" = CURRENT_TIMESTAMP
    WHERE "ExternalReference"."contractId" IS NULL OR "ExternalReference"."contractId" = EXCLUDED."contractId";
    IF NOT FOUND THEN RAISE EXCEPTION 'external_contract_reference_conflict' USING ERRCODE = '23514'; END IF;
  END IF;

  INSERT INTO public."AuditEvent" (
    "organizationId", "userId", "actorType", "actorId", "action",
    "entityType", "entityId", "after"
  ) VALUES (
    p_organization_id, p_actor_user_id, 'user', p_actor_user_id,
    'register_existing_tenant', 'contract', v_contract_id,
    jsonb_build_object(
      'personId', v_person_id,
      'personCreated', v_person_created,
      'unitId', p_unit_id,
      'contractNumber', v_contract_number
    )
  );
  RETURN jsonb_build_object(
    'person', jsonb_build_object(
      'id', v_person_id,
      'firstName', v_person."firstName",
      'lastName', v_person."lastName",
      'email', v_person."email"
    ),
    'contract', jsonb_build_object(
      'id', v_contract_id,
      'contractNumber', v_contract_number,
      'status', 'ACTIVE'
    ),
    'personCreated', v_person_created
  );
END
$function$;

CREATE OR REPLACE FUNCTION public.persist_external_invoice(
  p_organization_id text,
  p_external_system text,
  p_entity_type text,
  p_external_id text,
  p_person_id text,
  p_contract_id text,
  p_unit_id text,
  p_credits_invoice_id text,
  p_status public."InvoiceStatus",
  p_invoice jsonb,
  p_source_version text DEFAULT NULL,
  p_source_updated_at timestamp without time zone DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_reference public."ExternalReference"%ROWTYPE;
  v_invoice public."Invoice"%ROWTYPE;
  v_invoice_id text;
  v_status_allowed boolean;
  v_line jsonb;
  v_index integer := 0;
  v_incoming_version text := nullif(trim(p_source_version), '');
  v_version_order integer;
  v_existing_version text;
  v_currency text := nullif(upper(trim(p_invoice->>'currency')), '');
  v_invoice_number text := p_invoice->>'invoiceNumber';
BEGIN
  PERFORM public.assert_service_role();
  PERFORM pg_advisory_xact_lock(hashtextextended(
    jsonb_build_array('external-invoice', p_organization_id, p_external_system, p_entity_type, p_external_id)::text, 0
  ));
  SELECT * INTO v_reference
  FROM public."ExternalReference"
  WHERE "organizationId" = p_organization_id
    AND "externalSystem" = p_external_system
    AND "entityType" = p_entity_type
    AND "externalId" = p_external_id
  FOR UPDATE;

  IF FOUND AND v_reference."invoiceId" IS NOT NULL THEN
    v_existing_version := nullif(trim(v_reference."sourceVersion"), '');
    IF v_incoming_version IS NOT NULL AND v_incoming_version = v_existing_version THEN
      v_version_order := 0;
    ELSIF v_incoming_version ~ '^[0-9]{1,100}$' AND v_existing_version ~ '^[0-9]{1,100}$' THEN
      v_version_order := sign(v_incoming_version::numeric - v_existing_version::numeric)::integer;
    END IF;
    -- A source timestamp takes precedence over provider revision ordering.
    IF (v_reference."sourceUpdatedAt" IS NOT NULL
        AND (p_source_updated_at IS NULL OR p_source_updated_at < v_reference."sourceUpdatedAt"))
       OR (p_source_updated_at IS NOT DISTINCT FROM v_reference."sourceUpdatedAt"
           AND (v_version_order <= 0 OR
                (v_reference."sourceUpdatedAt" IS NOT NULL AND v_version_order IS NULL)))
       OR (p_source_updated_at IS NULL AND v_existing_version IS NOT NULL AND v_incoming_version IS NULL) THEN
      RETURN jsonb_build_object('status', 'skipped', 'invoiceId', v_reference."invoiceId");
    END IF;

    SELECT * INTO v_invoice
    FROM public."Invoice"
    WHERE id = v_reference."invoiceId" AND "organizationId" = p_organization_id
    FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'referenced_invoice_not_found'; END IF;
    IF p_person_id IS DISTINCT FROM v_invoice."personId"
       OR p_contract_id IS DISTINCT FROM v_invoice."contractId"
       OR p_unit_id IS DISTINCT FROM v_invoice."unitId"
    THEN RETURN jsonb_build_object('status','review','reason','invoice_identity_mismatch'); END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public."Person" p WHERE p.id = v_invoice."personId" AND p."organizationId" = p_organization_id
    ) THEN RETURN jsonb_build_object('status','review','reason','customer_mismatch'); END IF;
    IF v_invoice."contractId" IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public."Contract" c JOIN public."ContractParty" cp ON cp."contractId" = c.id
      WHERE c.id = v_invoice."contractId" AND c."organizationId" = p_organization_id
        AND c."unitId" IS NOT DISTINCT FROM v_invoice."unitId"
        AND cp."personId" = v_invoice."personId" AND cp."role" IN ('TENANT','CO_TENANT')
    ) THEN RETURN jsonb_build_object('status','review','reason','contract_party_mismatch'); END IF;
    IF v_invoice."unitId" IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public."Unit" u WHERE u.id = v_invoice."unitId" AND u."organizationId" = p_organization_id
    ) THEN RETURN jsonb_build_object('status','review','reason','unit_mismatch'); END IF;
    IF coalesce(p_credits_invoice_id, v_invoice."creditsInvoiceId") IS NOT NULL AND (
      NOT (v_invoice."isCreditNote") OR coalesce(p_credits_invoice_id, v_invoice."creditsInvoiceId") = v_invoice.id OR NOT EXISTS (
        SELECT 1 FROM public."Invoice" original
        WHERE original.id = coalesce(p_credits_invoice_id, v_invoice."creditsInvoiceId") AND original."organizationId" = p_organization_id
          AND original."personId" = v_invoice."personId" AND NOT original."isCreditNote"
          AND upper(trim(original.currency)) = coalesce(v_currency, upper(trim(v_invoice.currency)))
      )
    ) THEN RETURN jsonb_build_object('status','review','reason','credit_origin_mismatch'); END IF;
    IF v_currency IS NOT NULL AND v_currency <> upper(trim(v_invoice.currency)) AND EXISTS (
      SELECT 1 FROM public."PaymentAllocation" pa
      JOIN public."Payment" payment ON payment.id = pa."paymentId"
      WHERE pa."invoiceId" = v_invoice.id AND upper(trim(payment.currency)) <> v_currency
    ) THEN
      RETURN jsonb_build_object('status', 'review', 'reason', 'currency_mismatch');
    END IF;
    IF v_invoice_number IS DISTINCT FROM v_invoice."invoiceNumber" THEN
      RETURN jsonb_build_object('status', 'review', 'reason', 'changed_invoice_number');
    END IF;
    v_status_allowed := v_invoice.status = p_status OR CASE v_invoice.status
      WHEN 'DRAFT' THEN p_status IN ('SENT', 'CANCELLED')
      WHEN 'SENT' THEN p_status IN ('PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CREDITED', 'CANCELLED', 'DISPUTED')
      WHEN 'PARTIALLY_PAID' THEN p_status IN ('PAID', 'OVERDUE', 'CREDITED', 'DISPUTED')
      WHEN 'PAID' THEN p_status IN ('CREDITED')
      WHEN 'OVERDUE' THEN p_status IN ('REMINDED', 'PARTIALLY_PAID', 'PAID', 'COLLECTION', 'CREDITED', 'DISPUTED')
      WHEN 'REMINDED' THEN p_status IN ('PARTIALLY_PAID', 'PAID', 'COLLECTION', 'CREDITED', 'DISPUTED')
      WHEN 'COLLECTION' THEN p_status IN ('PAID', 'PARTIALLY_PAID', 'CREDITED')
      WHEN 'DISPUTED' THEN p_status IN ('SENT', 'PAID', 'CREDITED', 'CANCELLED')
      ELSE false
    END;
    -- A rejected transition must not apply the financial snapshot or advance its revision.
    IF NOT coalesce(v_status_allowed, false) THEN
      RETURN jsonb_build_object('status','review','reason','status_conflict','invoiceId',v_invoice.id,
        'statusConflict',true,'internalStatus',v_invoice.status,'externalStatus',p_status);
    END IF;
    UPDATE public."Invoice"
    SET status = p_status,
        "invoiceDate" = coalesce((p_invoice->>'invoiceDate')::timestamp, "invoiceDate"),
        "periodStart" = CASE WHEN p_invoice ? 'periodStart' THEN nullif(p_invoice->>'periodStart', '')::timestamp ELSE "periodStart" END,
        "periodEnd" = CASE WHEN p_invoice ? 'periodEnd' THEN nullif(p_invoice->>'periodEnd', '')::timestamp ELSE "periodEnd" END,
        "totalAmount" = coalesce((p_invoice->>'totalAmount')::numeric, "totalAmount"),
        "vatAmount" = coalesce((p_invoice->>'vatAmount')::numeric, "vatAmount"),
        currency = coalesce(v_currency, currency),
        bankgiro = CASE WHEN p_invoice ? 'bankgiro' THEN nullif(p_invoice->>'bankgiro', '') ELSE bankgiro END,
        "creditsInvoiceId" = coalesce(p_credits_invoice_id, "creditsInvoiceId"),
        "paidAmount" = coalesce((p_invoice->>'paidAmount')::numeric, "paidAmount"),
        "dueDate" = coalesce((p_invoice->>'dueDate')::timestamp, "dueDate"),
        ocr = CASE WHEN p_invoice ? 'ocr' THEN nullif(p_invoice->>'ocr', '') ELSE ocr END,
        reference = CASE WHEN p_invoice ? 'reference' THEN nullif(p_invoice->>'reference', '') ELSE reference END,
        "updatedAt" = now()
    WHERE id = v_invoice.id;
    IF jsonb_typeof(p_invoice->'lines') = 'array' THEN
      DELETE FROM public."InvoiceLine" WHERE "invoiceId" = v_invoice.id;
      INSERT INTO public."InvoiceLine" (
        id, "invoiceId", description, quantity, "unitPrice", "vatRate", amount, "sortOrder"
      )
      SELECT gen_random_uuid()::text, v_invoice.id, line->>'description',
        (line->>'quantity')::numeric, (line->>'unitPrice')::numeric,
        (line->>'vatRate')::numeric, (line->>'amount')::numeric, position - 1
      FROM jsonb_array_elements(p_invoice->'lines') WITH ORDINALITY AS entry(line, position);
    END IF;
    IF v_invoice.status <> p_status AND v_status_allowed THEN
      INSERT INTO public."InvoiceStatusEvent" (
        id, "invoiceId", "fromStatus", "toStatus", source
      ) VALUES (
        gen_random_uuid()::text, v_invoice.id, v_invoice.status, p_status, 'sync'
      );
    END IF;
    UPDATE public."ExternalReference"
    SET "lastSyncedAt" = now(),
        "syncStatus" = 'synced',
        "sourceVersion" = v_incoming_version,
        "sourceUpdatedAt" = p_source_updated_at,
        "updatedAt" = now()
    WHERE id = v_reference.id;
    RETURN jsonb_build_object(
      'status', 'updated',
      'invoiceId', v_invoice.id,
      'statusConflict', NOT v_status_allowed,
      'internalStatus', v_invoice.status,
      'externalStatus', p_status
    );
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(
    jsonb_build_array('invoice-number', p_organization_id, v_invoice_number)::text, 0
  ));
  IF EXISTS (
    SELECT 1 FROM public."Invoice"
    WHERE "organizationId" = p_organization_id
      AND "invoiceNumber" = v_invoice_number
  ) THEN
    RETURN jsonb_build_object('status', 'review', 'reason', 'duplicate_invoice_number');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public."Person" p WHERE p.id = p_person_id AND p."organizationId" = p_organization_id
  ) THEN RETURN jsonb_build_object('status','review','reason','customer_mismatch'); END IF;
  IF p_contract_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public."Contract" c JOIN public."ContractParty" cp ON cp."contractId" = c.id
    WHERE c.id = p_contract_id AND c."organizationId" = p_organization_id
      AND c."unitId" IS NOT DISTINCT FROM p_unit_id
      AND cp."personId" = p_person_id AND cp."role" IN ('TENANT','CO_TENANT')
  ) THEN RETURN jsonb_build_object('status','review','reason','contract_party_mismatch'); END IF;
  IF p_unit_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public."Unit" u WHERE u.id = p_unit_id AND u."organizationId" = p_organization_id
  ) THEN RETURN jsonb_build_object('status','review','reason','unit_mismatch'); END IF;
  IF p_credits_invoice_id IS NOT NULL AND (
    NOT (coalesce((p_invoice->>'isCreditNote')::boolean,false)) OR false OR NOT EXISTS (
      SELECT 1 FROM public."Invoice" original
      WHERE original.id = p_credits_invoice_id AND original."organizationId" = p_organization_id
        AND original."personId" = p_person_id AND NOT original."isCreditNote"
        AND upper(trim(original.currency)) = coalesce(v_currency,'SEK')
    )
  ) THEN RETURN jsonb_build_object('status','review','reason','credit_origin_mismatch'); END IF;

  v_invoice_id := gen_random_uuid()::text;
  INSERT INTO public."Invoice" (
    id, "organizationId", "personId", "contractId", "unitId", "invoiceNumber",
    status, "invoiceDate", "dueDate", "periodStart", "periodEnd", "totalAmount",
    "vatAmount", "paidAmount", currency, ocr, bankgiro, reference,
    "isCreditNote", "creditsInvoiceId"
  ) VALUES (
    v_invoice_id, p_organization_id, p_person_id, p_contract_id, p_unit_id,
    v_invoice_number, p_status,
    (p_invoice->>'invoiceDate')::timestamp,
    (p_invoice->>'dueDate')::timestamp,
    nullif(p_invoice->>'periodStart', '')::timestamp,
    nullif(p_invoice->>'periodEnd', '')::timestamp,
    (p_invoice->>'totalAmount')::numeric,
    coalesce((p_invoice->>'vatAmount')::numeric, 0),
    coalesce((p_invoice->>'paidAmount')::numeric, 0),
    coalesce(v_currency, 'SEK'),
    nullif(p_invoice->>'ocr', ''),
    nullif(p_invoice->>'bankgiro', ''),
    nullif(p_invoice->>'reference', ''),
    coalesce((p_invoice->>'isCreditNote')::boolean, false),
    p_credits_invoice_id
  );
  FOR v_line IN SELECT value FROM jsonb_array_elements(coalesce(p_invoice->'lines', '[]'::jsonb))
  LOOP
    INSERT INTO public."InvoiceLine" (
      id, "invoiceId", description, quantity, "unitPrice", "vatRate", amount, "sortOrder"
    ) VALUES (
      gen_random_uuid()::text, v_invoice_id, v_line->>'description',
      (v_line->>'quantity')::numeric, (v_line->>'unitPrice')::numeric,
      (v_line->>'vatRate')::numeric, (v_line->>'amount')::numeric, v_index
    );
    v_index := v_index + 1;
  END LOOP;
  INSERT INTO public."InvoiceStatusEvent" (id, "invoiceId", "toStatus", source)
  VALUES (gen_random_uuid()::text, v_invoice_id, p_status, 'sync');
  INSERT INTO public."ExternalReference" (
    id, "organizationId", "externalSystem", "entityType", "externalId",
    "invoiceId", "syncStatus", "lastSyncedAt", "sourceVersion", "sourceUpdatedAt"
  ) VALUES (
    gen_random_uuid()::text, p_organization_id, p_external_system, p_entity_type,
    p_external_id, v_invoice_id, 'synced', now(), v_incoming_version, p_source_updated_at
  )
  ON CONFLICT ("organizationId", "externalSystem", "entityType", "externalId")
  DO UPDATE SET "invoiceId" = EXCLUDED."invoiceId", "syncStatus" = 'synced',
    "lastSyncedAt" = now(), "sourceVersion" = EXCLUDED."sourceVersion",
    "sourceUpdatedAt" = EXCLUDED."sourceUpdatedAt", "updatedAt" = now()
  WHERE "ExternalReference"."invoiceId" IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'external_invoice_reference_conflict'; END IF;
  RETURN jsonb_build_object('status', 'created', 'invoiceId', v_invoice_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.finalize_contract_signing_source(p_contract_id text, p_version_id text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
  v_contract public."Contract"%ROWTYPE;
  v_version public."ContractVersion"%ROWTYPE;
  v_source jsonb;
  v_user_id text := public.current_app_user_id();
  v_hash text;
  v_key text;
  v_size integer;
  v_signatures jsonb;
  v_evidence jsonb;
BEGIN
  IF v_user_id IS NULL OR NOT public.app_has_permission('contracts:approve') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_contract FROM public."Contract" WHERE "id" = p_contract_id
    AND "organizationId" = public.current_app_organization_id() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'contract_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_contract."status" <> 'SIGNED' OR v_contract."landlordCountersignedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'contract_not_ready_for_countersign' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public."ContractSignature" cs
      WHERE cs."contractId" = p_contract_id AND cs."personId" = public.current_app_person_id()) THEN
    RAISE EXCEPTION 'countersigner_cannot_be_tenant_signer' USING ERRCODE = '42501';
  END IF;
  SELECT v.* INTO v_version FROM public."ContractVersion" v
  JOIN public."SigningSession" s ON s."contractVersionId" = v."id" AND s."contractId" = v."contractId"
  WHERE v."id" = p_version_id AND v."contractId" = p_contract_id AND s."status" = 'COMPLETED'
    AND v."sourceAssets" IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public."ContractVersion" n WHERE n."contractId" = p_contract_id
                    AND n."versionNumber" > v."versionNumber");
  IF NOT FOUND THEN RAISE EXCEPTION 'contract_signing_source_required' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (
    SELECT 1 FROM public."ContractParty" cp
    WHERE cp."contractId" = p_contract_id AND cp."requiredSignature" AND cp."role" <> 'LANDLORD'
      AND NOT EXISTS (SELECT 1 FROM public."ContractSignature" cs WHERE cs."contractPartyId" = cp."id"
                      AND cs."contractVersionId" = p_version_id AND cs."documentHash" = v_version."documentHash")
  ) THEN RAISE EXCEPTION 'tenant_signature_evidence_incomplete' USING ERRCODE = 'P0001'; END IF;

  SELECT jsonb_agg(jsonb_build_object('signatureId', cs."id", 'partyId', cs."contractPartyId",
    'signedAt', cs."signedAt", 'method', cs."authenticationMethod")
    ORDER BY cs."signedAt", cs."id") INTO v_signatures
  FROM public."ContractSignature" cs WHERE cs."contractId" = p_contract_id
    AND cs."contractVersionId" = p_version_id AND cs."documentHash" = v_version."documentHash";
  IF v_signatures IS NULL THEN RAISE EXCEPTION 'tenant_signature_evidence_incomplete' USING ERRCODE = 'P0001'; END IF;

  -- Metadata existence is checked in the RPC; byte hashes are verified by the server before invoking it.
  IF jsonb_typeof(v_version."sourceAssets") IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'contract_signing_source_required' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(v_version."sourceAssets") NOT BETWEEN 1 AND 5 OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_version."sourceAssets") asset
    WHERE NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'contract-drafts'
      AND o.name = asset->>'key' AND coalesce((o.metadata->>'size')::integer, 0) > 0)
  ) THEN RAISE EXCEPTION 'contract_signing_source_missing' USING ERRCODE = 'P0001'; END IF;
  v_source := v_version."sourceAssets" -> 0;
  v_hash := v_source->>'sha256';
  v_key := v_contract."organizationId" || '/' || p_contract_id || '/' || p_version_id || '.pdf';
  SELECT (o.metadata->>'size')::integer INTO v_size FROM storage.objects o
  WHERE o.bucket_id = 'signed-contracts' AND o.name = v_key;
  IF NOT FOUND OR COALESCE(v_size, 0) < 1 THEN
    RAISE EXCEPTION 'countersign_final_pdf_missing' USING ERRCODE = 'P0001';
  END IF;

  v_evidence := jsonb_build_object('contractVersionId', p_version_id, 'versionNumber', v_version."versionNumber",
    'documentHash', v_version."documentHash", 'finalPdfHash', v_hash, 'sourceAssets', v_version."sourceAssets",
    'signatures', v_signatures, 'countersignedAt', CURRENT_TIMESTAMP, 'countersignedByUserId', v_user_id);
  UPDATE public."ContractVersion" SET "finalPdfHash" = v_hash, "finalPdfStorageKey" = v_key, "lockedAt" = CURRENT_TIMESTAMP
  WHERE "id" = p_version_id;
  UPDATE public."Contract" SET "landlordCountersignedAt" = CURRENT_TIMESTAMP,
    "landlordCountersignedByUserId" = v_user_id, "finalDocumentHash" = v_hash,
    "finalPdfStorageKey" = v_key, "version" = "version" + 1 WHERE "id" = p_contract_id;
  INSERT INTO public."EvidenceReport" ("organizationId","contractId","contractVersionId","documentHash","finalPdfHash","report")
  VALUES (v_contract."organizationId", p_contract_id, p_version_id, v_version."documentHash", v_hash, v_evidence);
  INSERT INTO public."Document" ("organizationId","contractId","type","title","fileName","mimeType",
    "sizeBytes","storageKey","storageBucket","sha256","version","signStatus","uploadedByUserId")
  VALUES (v_contract."organizationId", p_contract_id, 'CONTRACT', 'Slutlig avtalsfil', v_source->>'name',
    'application/pdf', v_size, v_key, 'signed-contracts', v_hash, v_version."versionNumber", 'signed', v_user_id);
  PERFORM public.write_audit_event(v_contract."organizationId", 'contract_countersigned', 'contract', p_contract_id,
    NULL, jsonb_build_object('contractVersionId', p_version_id, 'finalPdfHash', v_hash));
  RETURN jsonb_build_object('contractId', p_contract_id, 'countersigned', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.submit_rental_application(
  p_listing_id text,
  p_person_id text,
  p_payload jsonb,
  p_idempotency_key text,
  p_request_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions, pg_temp
AS $$
DECLARE
  v_listing public."Listing"%ROWTYPE;
  v_application_id text := gen_random_uuid()::text;
  v_organization_id text;
  v_snapshot jsonb;
  v_snapshot_hash text;
  v_internal_transfer boolean;
  v_idempotency record;
  v_response jsonb;
  v_member jsonb;
BEGIN
  IF auth.role() <> 'service_role' AND public.current_app_person_id() IS DISTINCT FROM p_person_id THEN
    RAISE EXCEPTION 'person_mismatch' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_listing
  FROM public."Listing"
  WHERE "id" = p_listing_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'listing_not_found' USING ERRCODE = 'P0002'; END IF;
  v_organization_id := v_listing."organizationId";

  IF public.current_app_organization_id() IS DISTINCT FROM v_organization_id AND auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_idempotency
  FROM public.claim_idempotent_operation(
    v_organization_id, 'person', p_person_id, 'submit_rental_application',
    p_idempotency_key, p_request_hash, 120
  );
  IF v_idempotency."isReplay" THEN RETURN v_idempotency."responseBody"; END IF;

  IF v_listing."applicationDeadline" IS NOT NULL AND v_listing."applicationDeadline" < CURRENT_TIMESTAMP THEN
    RAISE EXCEPTION 'application_deadline_passed' USING ERRCODE = 'P0001';
  END IF;

  -- Coordinate with tenancy commands that write the unit. Fail with a
  -- recoverable conflict if a command already holds its lock.
  BEGIN
    PERFORM 1 FROM public."Unit"
    WHERE "id" = v_listing."unitId" AND "organizationId" = v_organization_id
    FOR SHARE NOWAIT;
  EXCEPTION WHEN lock_not_available THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = '40001';
  END;

  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.published_listing_catalog AS catalog
    WHERE catalog."id" = v_listing."id"
  ) THEN
    RAISE EXCEPTION 'listing_not_open' USING ERRCODE = 'P0001';
  END IF;

  -- Serialize submissions by person and object across different listing rows.
  PERFORM pg_advisory_xact_lock(hashtextextended(
    jsonb_build_array('rental_application', v_organization_id, v_listing."unitId", p_person_id)::text, 0));
  IF EXISTS (
    SELECT 1
    FROM public."Application" a
    JOIN public."Listing" l ON l."id" = a."listingId" AND l."organizationId" = a."organizationId"
    WHERE a."organizationId" = v_organization_id AND a."mainApplicantPersonId" = p_person_id
      AND l."unitId" = v_listing."unitId" AND a."status" NOT IN ('CLOSED', 'WITHDRAWN', 'DECLINED')
  ) THEN
    RAISE EXCEPTION 'active_application_exists' USING ERRCODE = '23505';
  END IF;

  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
      OR nullif(btrim(p_payload->>'employment'), '') IS NULL
      OR jsonb_typeof(p_payload->'monthlyIncome') IS DISTINCT FROM 'number'
      OR (p_payload->>'monthlyIncome')::numeric < 0
      OR (p_payload->>'monthlyIncome')::numeric > 100000000
      OR p_payload->>'consentVersion' IS DISTINCT FROM 'privacy-notice-ack-v1'
      OR coalesce(p_payload->>'consentTextHash','') !~ '^[0-9a-f]{64}$'
    THEN RAISE EXCEPTION 'application_payload_invalid' USING ERRCODE = '22023'; END IF;
  END IF;
  IF auth.role() IS DISTINCT FROM 'service_role'
     AND COALESCE(p_payload->'coApplicants', '[]'::jsonb) <> '[]'::jsonb THEN
    RAISE EXCEPTION 'co_applicants_not_supported' USING ERRCODE = '22023';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public."Contract" c
    JOIN public."ContractParty" cp ON cp."contractId" = c."id"
    WHERE c."organizationId" = v_organization_id
      AND c."status" = 'ACTIVE'
      AND cp."personId" = p_person_id
      AND cp."role" IN ('TENANT','CO_TENANT')
  ) INTO v_internal_transfer;

  INSERT INTO public."Application" (
    "id", "organizationId", "listingId", "mainApplicantPersonId", "status",
    "isInternalTransfer", "desiredMoveInDate", "currentHousing", "currentLandlord",
    "employment", "employer", "employmentType", "monthlyIncome", "otherIncome",
    "references", "pets", "vehicles", "specialNeeds", "message", "consentGivenAt",
    "consentVersion", "consentTextHash", "submittedAt"
  ) VALUES (
    v_application_id, v_organization_id, p_listing_id, p_person_id, 'SUBMITTED',
    COALESCE((p_payload->>'isInternalTransfer')::boolean, v_internal_transfer),
    NULLIF(p_payload->>'desiredMoveInDate','')::timestamp,
    NULLIF(p_payload->>'currentHousing',''), NULLIF(p_payload->>'currentLandlord',''),
    NULLIF(p_payload->>'employment',''), NULLIF(p_payload->>'employer',''),
    NULLIF(p_payload->>'employmentType',''), NULLIF(p_payload->>'monthlyIncome','')::numeric,
    NULLIF(p_payload->>'otherIncome',''), NULLIF(p_payload->>'references',''),
    NULLIF(p_payload->>'pets',''), NULLIF(p_payload->>'vehicles',''),
    NULLIF(p_payload->>'specialNeeds',''), NULLIF(p_payload->>'message',''), CURRENT_TIMESTAMP,
    COALESCE(NULLIF(p_payload->>'consentVersion',''), 'privacy-v1'),
    NULLIF(p_payload->>'consentTextHash',''), CURRENT_TIMESTAMP
  );

  INSERT INTO public."ApplicationMember" ("applicationId", "personId", "role")
  VALUES (v_application_id, p_person_id, 'MAIN_APPLICANT');

  FOR v_member IN SELECT value FROM jsonb_array_elements(COALESCE(p_payload->'coApplicants', '[]'::jsonb))
  LOOP
    IF NULLIF(v_member->>'personId','') IS NOT NULL THEN
      INSERT INTO public."ApplicationMember" ("applicationId", "personId", "role")
      SELECT v_application_id, p."id", 'CO_APPLICANT'
      FROM public."Person" p
      WHERE p."id" = v_member->>'personId' AND p."organizationId" = v_organization_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'co_applicant_not_found' USING ERRCODE = 'P0002'; END IF;
      INSERT INTO public."PersonRole" ("personId", "role")
      VALUES (v_member->>'personId', 'CO_APPLICANT') ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;

  INSERT INTO public."PersonRole" ("personId", "role")
  VALUES (p_person_id, 'APPLICANT') ON CONFLICT DO NOTHING;

  INSERT INTO public."ApplicationStatusEvent" ("applicationId", "toStatus", "comment")
  VALUES (v_application_id, 'SUBMITTED', 'Ansökan inskickad atomiskt');

  v_snapshot := jsonb_build_object(
    'applicationId', v_application_id,
    'listing', jsonb_build_object(
      'id', v_listing."id", 'title', v_listing."title", 'version', v_listing."updatedAt",
      'requirementProfile', v_listing."requirementProfile"
    ),
    'mainApplicantPersonId', p_person_id,
    'submittedPayload', p_payload,
    'submittedAt', CURRENT_TIMESTAMP
  );
  v_snapshot_hash := encode(digest(convert_to(v_snapshot::text, 'UTF8'), 'sha256'), 'hex');

  INSERT INTO public."ApplicationSnapshot" (
    "organizationId", "applicationId", "snapshot", "snapshotHash"
  ) VALUES (v_organization_id, v_application_id, v_snapshot, v_snapshot_hash);

  INSERT INTO public."Notification" (
    "organizationId", "personId", "eventType", "title", "body"
  ) VALUES (
    v_organization_id, p_person_id, 'application_received', 'Ansökan mottagen',
    'Vi har tagit emot din ansökan för ' || v_listing."title" || '.'
  );

  PERFORM public.enqueue_outbox_event(
    v_organization_id, 'application.submitted', 'application', v_application_id,
    p_person_id, jsonb_build_object('applicationId', v_application_id, 'listingId', p_listing_id),
    'application.submitted:' || v_application_id
  );
  PERFORM public.write_audit_event(
    v_organization_id, 'application_submitted', 'application', v_application_id,
    NULL, jsonb_build_object('listingId', p_listing_id, 'personId', p_person_id,
      'snapshotHash', v_snapshot_hash, 'internalTransfer', COALESCE((p_payload->>'isInternalTransfer')::boolean, v_internal_transfer)),
    'person', p_person_id, p_idempotency_key
  );

  v_response := jsonb_build_object(
    'applicationId', v_application_id,
    'listingId', p_listing_id,
    'status', 'SUBMITTED',
    'snapshotHash', v_snapshot_hash,
    'isInternalTransfer', COALESCE((p_payload->>'isInternalTransfer')::boolean, v_internal_transfer)
  );
  PERFORM public.complete_idempotent_operation(v_idempotency."recordId", 201, v_response);
  RETURN v_response;
END;
$$;

CREATE OR REPLACE FUNCTION public.close_partial_contract_signing(p_contract_id text, p_version_id text, p_reason text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_actor text := public.current_app_user_id();
  v_now timestamp := clock_timestamp() AT TIME ZONE 'UTC';
  v_contract public."Contract"%ROWTYPE;
  v_offer_id text;
  v_application_id text;
  v_reason text := btrim(p_reason);
BEGIN
  IF v_actor IS NULL OR v_org IS NULL OR NOT public.app_has_permission('contracts:approve') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF v_reason IS NULL OR length(v_reason) NOT BETWEEN 5 AND 500 THEN
    RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM public."SigningSession" s WHERE s."organizationId" = v_org
    AND s."contractId" = p_contract_id ORDER BY s.id FOR UPDATE NOWAIT;
  SELECT * INTO v_contract FROM public."Contract" WHERE id = p_contract_id AND "organizationId" = v_org
    FOR UPDATE NOWAIT;
  IF NOT FOUND OR v_contract.status <> 'PARTIALLY_SIGNED' OR NOT EXISTS (
    SELECT 1 FROM public."ContractVersion" v
    JOIN public."ContractSignature" cs ON cs."contractVersionId" = v.id
      AND cs."contractId" = p_contract_id AND cs."organizationId" = v_org
    WHERE v.id = p_version_id AND v."contractId" = p_contract_id
      AND cs."documentHash" = v."documentHash"
      AND NOT EXISTS (SELECT 1 FROM public."ContractVersion" newer
        WHERE newer."contractId" = p_contract_id AND newer."versionNumber" > v."versionNumber")
  ) OR NOT EXISTS (
    SELECT 1 FROM public."SigningSession" WHERE "organizationId" = v_org AND "contractId" = p_contract_id
      AND "contractVersionId" = p_version_id AND status IN ('OPEN','EXPIRED') AND "expiresAt" <= v_now
  ) OR EXISTS (
    SELECT 1 FROM public."SigningSession" WHERE "organizationId" = v_org AND "contractId" = p_contract_id
      AND (status = 'COMPLETED' OR (status = 'OPEN' AND "expiresAt" > v_now))
  ) THEN RAISE EXCEPTION 'expired_partial_signing_required' USING ERRCODE = '55000'; END IF;

  -- Avoid racing a newer offer or operational status change.
  PERFORM 1 FROM public."Unit" WHERE id = v_contract."unitId" AND "organizationId" = v_org FOR UPDATE NOWAIT;
  UPDATE public."Reservation" SET status = 'RELEASED', "releasedAt" = v_now, "updatedAt" = v_now
  WHERE "organizationId" = v_org AND "contractId" = p_contract_id
    AND "unitId" = v_contract."unitId" AND status = 'ACTIVE'
  RETURNING "offerId" INTO v_offer_id;

  UPDATE public."SigningSession" SET status = 'CANCELLED' WHERE "organizationId" = v_org
    AND "contractId" = p_contract_id AND status IN ('OPEN','EXPIRED');
  UPDATE public."Contract" SET status = 'RESCINDED', version = version + 1 WHERE id = p_contract_id;
  -- Only release a status owned by the signing flow; never override a manual hold.
  UPDATE public."Unit" u SET status = CASE
    WHEN EXISTS (SELECT 1 FROM public."Listing" l WHERE l."organizationId" = v_org AND l."unitId" = u.id
      AND l.status = 'PUBLISHED' AND (l."applicationDeadline" IS NULL OR l."applicationDeadline" >= v_now))
    THEN 'PUBLISHED'::public."UnitStatus" ELSE 'NOT_PUBLISHED'::public."UnitStatus" END
  WHERE u.id = v_contract."unitId" AND u."organizationId" = v_org AND u.status IN ('CONTRACT_SENT','RESERVED')
    AND NOT EXISTS (SELECT 1 FROM public."Reservation" r WHERE r."organizationId" = v_org AND r."unitId" = u.id AND r.status = 'ACTIVE')
    AND NOT EXISTS (SELECT 1 FROM public."Contract" c WHERE c."organizationId" = v_org AND c."unitId" = u.id
      AND c.status IN ('SENT_FOR_SIGNING','PARTIALLY_SIGNED','SIGNED','ACTIVE','TERMINATED'));
  UPDATE public."Offer" SET status = 'WITHDRAWN', "respondedAt" = v_now, version = version + 1
  WHERE id = v_offer_id AND "organizationId" = v_org AND "contractId" = p_contract_id AND status = 'ACCEPTED'
  RETURNING "applicationId" INTO v_application_id;
  UPDATE public."Application" SET status = 'UNDER_REVIEW', version = version + 1
  WHERE id = v_application_id AND "organizationId" = v_org AND status = 'CONTRACT_SENT';
  IF FOUND THEN
    INSERT INTO public."ApplicationStatusEvent" ("applicationId", "fromStatus", "toStatus", "comment")
    VALUES (v_application_id, 'CONTRACT_SENT', 'UNDER_REVIEW', 'Signeringen avslutades av handläggaren.');
  END IF;
  INSERT INTO public."ContractStatusEvent" ("contractId", "fromStatus", "toStatus", "comment")
  VALUES (p_contract_id, 'PARTIALLY_SIGNED', 'RESCINDED', 'Signeringen avslutades efter passerad frist.');
  PERFORM public.write_audit_event(v_org, 'partial_signing_closed', 'contract', p_contract_id,
    jsonb_build_object('status', 'PARTIALLY_SIGNED'),
    jsonb_build_object('status', 'RESCINDED', 'versionId', p_version_id, 'reason', v_reason), 'user', v_actor);
END;
$function$;

-- Routing currently uses organization and provider, not connection id.
-- Fail rather than silently disable existing ambiguous connections.
CREATE UNIQUE INDEX "IntegrationConnection_one_active_provider_per_org"
  ON public."IntegrationConnection" ("organizationId", provider) WHERE "isActive";


CREATE OR REPLACE FUNCTION public.change_work_order_status(
  p_organization_id text,
  p_work_order_id text,
  p_expected_status public."WorkOrderStatus",
  p_to_status public."WorkOrderStatus",
  p_actor_user_id text,
  p_supplier_id text,
  p_time_reported numeric,
  p_materials_used text,
  p_cost numeric,
  p_notes text,
  p_scheduled_at timestamp without time zone,
  p_offered_supplier_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_order public."WorkOrder"%ROWTYPE;
  v_allowed boolean := false;
  v_effective_supplier_id text;
  v_request_id text;
  v_request_status public."MaintenanceStatus";
  v_original_request_status public."MaintenanceStatus";
  v_comment text;
  v_all_done boolean;
BEGIN
  SELECT "requestId" INTO v_request_id FROM public."WorkOrder"
  WHERE "id" = p_work_order_id AND "organizationId" = p_organization_id
    AND (p_supplier_id IS NULL OR "supplierId" = p_supplier_id);

  IF v_request_id IS NOT NULL THEN
    -- Serialize sibling orders and use the same lock order as order creation.
    SELECT "status" INTO v_request_status FROM public."MaintenanceRequest"
    WHERE "id" = v_request_id AND "organizationId" = p_organization_id
    FOR UPDATE;
  END IF;

  SELECT * INTO v_order
  FROM public."WorkOrder"
  WHERE "id" = p_work_order_id
    AND "organizationId" = p_organization_id
    AND (p_supplier_id IS NULL OR "supplierId" = p_supplier_id)
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'work_order_not_found'; END IF;
  IF p_expected_status IS NOT NULL AND v_order."status" <> p_expected_status THEN
    RAISE EXCEPTION 'optimistic_lock_conflict';
  END IF;
  IF p_supplier_id IS NOT NULL AND p_to_status IN ('APPROVED','INVOICED','CANCELLED') THEN
    RAISE EXCEPTION 'supplier_status_forbidden';
  END IF;

  v_allowed := CASE v_order."status"
    WHEN 'CREATED' THEN p_to_status = ANY(ARRAY['OFFERED','BOOKED','IN_PROGRESS','CANCELLED']::public."WorkOrderStatus"[])
    WHEN 'OFFERED' THEN p_to_status = ANY(ARRAY['ACCEPTED','REJECTED','CANCELLED']::public."WorkOrderStatus"[])
    WHEN 'ACCEPTED' THEN p_to_status = ANY(ARRAY['BOOKED','IN_PROGRESS','CANCELLED']::public."WorkOrderStatus"[])
    WHEN 'REJECTED' THEN p_to_status = ANY(ARRAY['OFFERED','CANCELLED']::public."WorkOrderStatus"[])
    WHEN 'BOOKED' THEN p_to_status = ANY(ARRAY['BOOKED','IN_PROGRESS','CANCELLED']::public."WorkOrderStatus"[])
    WHEN 'IN_PROGRESS' THEN p_to_status = ANY(ARRAY['DONE','CANCELLED']::public."WorkOrderStatus"[])
    WHEN 'DONE' THEN p_to_status = ANY(ARRAY['APPROVED','IN_PROGRESS']::public."WorkOrderStatus"[])
    WHEN 'APPROVED' THEN p_to_status = 'INVOICED'
    ELSE false
  END;
  IF NOT v_allowed THEN RAISE EXCEPTION 'invalid_work_order_transition'; END IF;

  IF p_to_status = 'BOOKED' AND COALESCE(p_scheduled_at, v_order."scheduledAt") IS NULL THEN
    RAISE EXCEPTION 'work_order_schedule_required';
  END IF;

  IF p_to_status = 'BOOKED' AND (
    (v_order.status = 'BOOKED' AND p_scheduled_at IS NULL)
    OR COALESCE(p_scheduled_at, v_order."scheduledAt") < (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
  ) THEN RAISE EXCEPTION 'work_order_schedule_in_past' USING ERRCODE = '22023'; END IF;
  IF p_time_reported IS NOT NULL AND (p_time_reported::text IN ('NaN','Infinity','-Infinity') OR p_time_reported < 0 OR p_time_reported > 100000000)
    OR p_cost IS NOT NULL AND (p_cost::text IN ('NaN','Infinity','-Infinity') OR p_cost < 0 OR p_cost > 100000000)
    OR p_to_status = 'DONE' AND p_time_reported IS NULL
  THEN RAISE EXCEPTION 'work_order_report_invalid' USING ERRCODE = '22023'; END IF;
  IF p_to_status <> 'DONE' AND (p_time_reported IS NOT NULL OR p_cost IS NOT NULL OR p_materials_used IS NOT NULL OR p_notes IS NOT NULL)
  THEN RAISE EXCEPTION 'work_order_report_invalid' USING ERRCODE = '22023'; END IF;

  v_effective_supplier_id := v_order."supplierId";
  IF p_to_status = 'OFFERED' THEN
    IF p_supplier_id IS NOT NULL THEN RAISE EXCEPTION 'supplier_status_forbidden'; END IF;
    v_effective_supplier_id := COALESCE(p_offered_supplier_id, v_order."supplierId");
    IF v_effective_supplier_id IS NULL THEN RAISE EXCEPTION 'work_order_supplier_required'; END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public."Supplier"
      WHERE "id" = v_effective_supplier_id AND "organizationId" = p_organization_id AND "isActive"
    ) THEN RAISE EXCEPTION 'supplier_not_found'; END IF;
  END IF;

  UPDATE public."WorkOrder"
  SET "status" = p_to_status,
      "supplierId" = v_effective_supplier_id,
      "completedAt" = CASE WHEN p_to_status = 'DONE' THEN CURRENT_TIMESTAMP WHEN p_to_status = 'IN_PROGRESS' THEN NULL ELSE "completedAt" END,
      "timeReported" = COALESCE(p_time_reported, "timeReported"),
      "materialsUsed" = COALESCE(p_materials_used, "materialsUsed"),
      "cost" = COALESCE(p_cost, "cost"),
      "notes" = COALESCE(p_notes, "notes"),
      "scheduledAt" = COALESCE(p_scheduled_at, "scheduledAt"),
      "approvedByUserId" = CASE WHEN p_to_status = 'APPROVED' THEN p_actor_user_id ELSE "approvedByUserId" END,
      "approvedAt" = CASE WHEN p_to_status = 'APPROVED' THEN CURRENT_TIMESTAMP ELSE "approvedAt" END
  WHERE "id" = p_work_order_id;

  PERFORM public.write_audit_event(
    p_organization_id, 'status_change', 'work_order', p_work_order_id,
    jsonb_build_object('status', v_order."status", 'supplierId', v_order."supplierId"),
    jsonb_build_object('status', p_to_status, 'supplierId', v_effective_supplier_id),
    'user', p_actor_user_id
  );
  v_original_request_status := v_request_status;
  v_comment := 'Status uppdaterad via arbetsorder #' || v_order."orderNumber";
  IF v_request_status IS NOT NULL AND p_to_status IN ('BOOKED', 'IN_PROGRESS', 'DONE') THEN
    IF v_request_status = 'RECEIVED' THEN
      PERFORM public.change_maintenance_status(
        p_organization_id, v_request_id, v_request_status, 'CONFIRMED', v_comment, p_actor_user_id
      );
      v_request_status := 'CONFIRMED';
    ELSIF v_request_status = 'DONE' AND v_order."status" = 'DONE' AND p_to_status = 'IN_PROGRESS' THEN
      PERFORM public.change_maintenance_status(
        p_organization_id, v_request_id, v_request_status, 'REOPENED', v_comment, p_actor_user_id
      );
      v_request_status := 'REOPENED';
    END IF;
    IF v_request_status IN ('CONFIRMED', 'ASSESSING', 'NEEDS_INFO', 'REOPENED') THEN
      PERFORM public.change_maintenance_status(
        p_organization_id, v_request_id, v_request_status, 'ASSIGNED', v_comment, p_actor_user_id
      );
      v_request_status := 'ASSIGNED';
    END IF;
    IF p_to_status = 'BOOKED' AND v_request_status = 'ASSIGNED' THEN
      PERFORM public.change_maintenance_status(
        p_organization_id, v_request_id, v_request_status, 'BOOKED', v_comment, p_actor_user_id
      );
      v_request_status := 'BOOKED';
    ELSIF p_to_status IN ('IN_PROGRESS', 'DONE') AND v_request_status IN ('ASSIGNED', 'BOOKED') THEN
      PERFORM public.change_maintenance_status(
        p_organization_id, v_request_id, v_request_status, 'IN_PROGRESS', v_comment, p_actor_user_id
      );
      v_request_status := 'IN_PROGRESS';
    END IF;
  END IF;

  IF p_to_status IN ('DONE', 'CANCELLED') AND v_request_status IN (
    'IN_PROGRESS', 'WAITING_TENANT', 'WAITING_CONTRACTOR', 'WAITING_MATERIAL'
  ) THEN
    SELECT EXISTS (
      SELECT 1 FROM public."WorkOrder"
      WHERE "requestId" = v_request_id AND "organizationId" = p_organization_id
        AND "status" IN ('DONE', 'APPROVED', 'INVOICED')
    ) AND NOT EXISTS (
      SELECT 1 FROM public."WorkOrder"
      WHERE "requestId" = v_request_id AND "organizationId" = p_organization_id
        AND "status" NOT IN ('DONE', 'APPROVED', 'INVOICED', 'CANCELLED')
    ) INTO v_all_done;
    IF v_all_done THEN
      PERFORM public.change_maintenance_status(
        p_organization_id, v_request_id, v_request_status, 'DONE', v_comment, p_actor_user_id
      );
      v_request_status := 'DONE';
    END IF;
  END IF;

  IF p_to_status = 'CANCELLED' AND v_request_status = 'BOOKED' AND NOT EXISTS (
    SELECT 1 FROM public."WorkOrder"
    WHERE "requestId" = v_request_id AND "organizationId" = p_organization_id
      AND "status" = 'BOOKED'
  ) THEN
    PERFORM public.change_maintenance_status(
      p_organization_id, v_request_id, v_request_status, 'ASSIGNED', v_comment, p_actor_user_id
    );
    v_request_status := 'ASSIGNED';
  END IF;

  RETURN jsonb_build_object(
    'id', p_work_order_id, 'status', p_to_status, 'maintenanceRequestId', v_request_id,
    'maintenanceStatus', CASE WHEN v_request_status IS DISTINCT FROM v_original_request_status
                             THEN v_request_status END
  );
END
$function$;

CREATE OR REPLACE FUNCTION public.change_maintenance_status(
  p_organization_id text,
  p_request_id text,
  p_expected_status public."MaintenanceStatus",
  p_to_status public."MaintenanceStatus",
  p_comment text,
  p_actor_user_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_request public."MaintenanceRequest"%ROWTYPE;
  v_allowed boolean := false;
BEGIN
  SELECT * INTO v_request
  FROM public."MaintenanceRequest"
  WHERE "id" = p_request_id AND "organizationId" = p_organization_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'maintenance_request_not_found'; END IF;
  IF p_expected_status IS NOT NULL AND v_request."status" <> p_expected_status THEN
    RAISE EXCEPTION 'optimistic_lock_conflict';
  END IF;

  v_allowed := CASE v_request."status"
    WHEN 'RECEIVED' THEN p_to_status = ANY(ARRAY['CONFIRMED','REJECTED']::public."MaintenanceStatus"[])
    WHEN 'CONFIRMED' THEN p_to_status = ANY(ARRAY['ASSESSING','ASSIGNED','REJECTED']::public."MaintenanceStatus"[])
    WHEN 'ASSESSING' THEN p_to_status = ANY(ARRAY['NEEDS_INFO','ASSIGNED','REJECTED']::public."MaintenanceStatus"[])
    WHEN 'NEEDS_INFO' THEN p_to_status = ANY(ARRAY['ASSESSING','ASSIGNED','REJECTED']::public."MaintenanceStatus"[])
    WHEN 'ASSIGNED' THEN p_to_status = ANY(ARRAY['BOOKED','IN_PROGRESS','ASSESSING']::public."MaintenanceStatus"[])
    WHEN 'BOOKED' THEN p_to_status = ANY(ARRAY['IN_PROGRESS','ASSIGNED']::public."MaintenanceStatus"[])
    WHEN 'IN_PROGRESS' THEN p_to_status = ANY(ARRAY['WAITING_TENANT','WAITING_CONTRACTOR','WAITING_MATERIAL','DONE']::public."MaintenanceStatus"[])
    WHEN 'WAITING_TENANT' THEN p_to_status = ANY(ARRAY['IN_PROGRESS','DONE']::public."MaintenanceStatus"[])
    WHEN 'WAITING_CONTRACTOR' THEN p_to_status = ANY(ARRAY['IN_PROGRESS','DONE']::public."MaintenanceStatus"[])
    WHEN 'WAITING_MATERIAL' THEN p_to_status = ANY(ARRAY['IN_PROGRESS','DONE']::public."MaintenanceStatus"[])
    WHEN 'DONE' THEN p_to_status = ANY(ARRAY['QUALITY_CHECK','CLOSED','REOPENED']::public."MaintenanceStatus"[])
    WHEN 'QUALITY_CHECK' THEN p_to_status = ANY(ARRAY['CLOSED','REOPENED']::public."MaintenanceStatus"[])
    WHEN 'CLOSED' THEN p_to_status = 'REOPENED'
    WHEN 'REJECTED' THEN p_to_status = 'REOPENED'
    WHEN 'REOPENED' THEN p_to_status = ANY(ARRAY['ASSESSING','ASSIGNED','IN_PROGRESS']::public."MaintenanceStatus"[])
    ELSE false
  END;
  IF NOT v_allowed THEN RAISE EXCEPTION 'invalid_maintenance_transition'; END IF;

  UPDATE public."MaintenanceRequest"
  SET "status" = p_to_status,
      "closedAt" = CASE WHEN p_to_status = 'CLOSED' THEN CURRENT_TIMESTAMP WHEN p_to_status = 'REOPENED' THEN NULL ELSE "closedAt" END
  WHERE "id" = p_request_id;

  INSERT INTO public."MaintenanceStatusEvent" (
    "requestId", "fromStatus", "toStatus", "comment", "changedByUserId"
  ) VALUES (
    p_request_id, v_request."status", p_to_status, p_comment, p_actor_user_id
  );

  IF v_request."personId" IS NOT NULL AND p_to_status IN ('DONE', 'CLOSED') THEN
    INSERT INTO public."Notification" (
      "organizationId", "personId", "eventType", "title", "body"
    ) VALUES (
      p_organization_id, v_request."personId", 'maintenance_done',
      'Felanmälan #' || v_request."requestNumber" ||
        CASE WHEN p_to_status = 'DONE' THEN ' åtgärdad' ELSE ' stängd' END,
      'Ärendet "' || v_request."title" || '" har uppdaterats.'
    );
  END IF;

  PERFORM public.write_audit_event(
    p_organization_id, 'status_change', 'maintenance_request', p_request_id,
    jsonb_build_object('status', v_request."status"),
    jsonb_build_object('status', p_to_status),
    'user', p_actor_user_id
  );
  RETURN jsonb_build_object('id', p_request_id, 'status', p_to_status);
END
$function$;

CREATE OR REPLACE FUNCTION public.current_contract_signing_source(p_contract_id text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
  SELECT jsonb_build_object('versionId', v."id", 'versionNumber', v."versionNumber",
    'documentHash', v."documentHash", 'assets', v."sourceAssets",
    'canSign', c."status" IN ('SENT_FOR_SIGNING','PARTIALLY_SIGNED') AND s."status" = 'OPEN'
      AND s."expiresAt" > CURRENT_TIMESTAMP AND cp."requiredSignature" AND cp."signedAt" IS NULL)
  FROM public."Contract" c
  JOIN public."ContractParty" cp ON cp."contractId" = c."id"
  JOIN public."SigningSession" s ON s."contractId" = c."id" AND s."organizationId" = c."organizationId"
  JOIN public."ContractVersion" v ON v."id" = s."contractVersionId" AND v."contractId" = c."id"
  WHERE c."id" = p_contract_id AND c."organizationId" = public.current_app_organization_id()
    AND cp."personId" = public.current_app_person_id() AND cp."role" <> 'LANDLORD'
    AND v."sourceAssets" IS NOT NULL AND (s."status" IN ('OPEN','COMPLETED') OR EXISTS (
       SELECT 1 FROM public."ContractSignature" cs
       WHERE cs."signingSessionId" = s.id AND cs."contractVersionId" = v.id AND cs."personId" = cp."personId"
         AND cs."documentHash" = v."documentHash"
     ))
    AND NOT EXISTS (SELECT 1 FROM public."ContractVersion" n
                    WHERE n."contractId" = c."id" AND n."versionNumber" > v."versionNumber")
  ORDER BY s."createdAt" DESC, s."id" LIMIT 1
$function$;

-- FAD-252: the existing shared-reply command and its notification run within the same idempotent transaction.
CREATE FUNCTION public.add_shared_maintenance_reply_once(
  p_organization_id text, p_request_id text, p_actor_user_id text, p_person_id text,
  p_author_name text, p_body text, p_operation_id text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp
AS $function$
DECLARE
  v_claim record;
  v_response jsonb := '{"saved":true}'::jsonb;
BEGIN
  PERFORM public.assert_service_role();
  IF p_operation_id IS NULL OR p_operation_id !~ '^[0-9a-fA-F-]{36}$' OR p_actor_user_id IS NULL
    OR nullif(btrim(p_body),'') IS NULL OR length(p_body)>4000
  THEN RAISE EXCEPTION 'maintenance_reply_invalid' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public."User" u WHERE u.id=p_actor_user_id AND u."organizationId"=p_organization_id AND u."isActive"
      AND (p_person_id IS NULL OR u."personId"=p_person_id))
  THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_claim FROM public.claim_idempotent_operation(
    p_organization_id, 'user', p_actor_user_id, 'maintenance_shared_reply', p_operation_id,
    encode(digest(convert_to(jsonb_build_array(p_request_id,p_person_id,btrim(p_body))::text,'UTF8'),'sha256'),'hex'),120);
  IF v_claim."isReplay" THEN RETURN v_claim."responseBody"; END IF;
  PERFORM public.add_shared_maintenance_reply(p_organization_id,p_request_id,p_actor_user_id,p_person_id,p_author_name,p_body);
  PERFORM public.complete_idempotent_operation(v_claim."recordId",200,v_response);
  RETURN v_response;
END
$function$;
REVOKE ALL ON FUNCTION public.add_shared_maintenance_reply_once(text,text,text,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.add_shared_maintenance_reply_once(text,text,text,text,text,text,text) TO service_role;

COMMIT;
