BEGIN;

CREATE OR REPLACE FUNCTION public.accept_rental_offer(p_offer_id text,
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
  SELECT * INTO v_unit FROM public."Unit" WHERE "id" = v_listing."unitId" FOR UPDATE;
  SELECT * INTO v_application FROM public."Application" WHERE "id" = v_offer."applicationId" FOR UPDATE;

  IF v_listing."category" = 'SALE' THEN
    RAISE EXCEPTION 'unit_type_not_rentable' USING ERRCODE = '22023';
  END IF;
  v_contract_type := public.contract_type_for_unit(v_unit."type");

  IF EXISTS (
    SELECT 1 FROM public."Reservation"
    WHERE "unitId" = v_unit."id" AND "status" = 'ACTIVE'
  ) THEN RAISE EXCEPTION 'unit_already_reserved' USING ERRCODE = '23P01'; END IF;
  IF EXISTS (
    SELECT 1 FROM public."Contract"
    WHERE "unitId" = v_unit."id" AND "status" IN ('SENT_FOR_SIGNING','PARTIALLY_SIGNED','SIGNED','ACTIVE')
  ) THEN RAISE EXCEPTION 'unit_has_binding_contract' USING ERRCODE = '23P01'; END IF;

  INSERT INTO public."Counter" ("organizationId", "key", "value")
  VALUES (v_offer."organizationId", 'contract', 1)
  ON CONFLICT ("organizationId", "key") DO UPDATE SET "value" = public."Counter"."value" + 1
  RETURNING "value" INTO v_sequence;

  v_contract_number := 'HK-' || to_char(CURRENT_DATE, 'YYYY') || '-' || lpad(v_sequence::text, 6, '0');
  v_start := COALESCE(p_start_date, v_application."desiredMoveInDate", v_listing."moveInDate", CURRENT_TIMESTAMP);
  v_content := jsonb_build_object(
    'contractNumber', v_contract_number,
    'unitId', v_unit."id",
    'rent', COALESCE(v_listing."rent", v_unit."rent", 0),
    'startDate', v_start,
    'offerId', v_offer."id"
  );
  v_hash := encode(digest(convert_to(v_content::text, 'UTF8'), 'sha256'), 'hex');

  INSERT INTO public."Contract" (
    "id", "organizationId", "unitId", "contractNumber", "type", "status",
    "startDate", "noticePeriodMonths", "rent", "deposit"
  ) VALUES (
    v_contract_id, v_offer."organizationId", v_unit."id", v_contract_number,
    v_contract_type,
    'SENT_FOR_SIGNING', v_start, v_unit."noticePeriodMonths",
    COALESCE(v_listing."rent", v_unit."rent", 0), v_unit."deposit"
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

  UPDATE public."Offer"
  SET "status" = 'WITHDRAWN', "respondedAt" = CURRENT_TIMESTAMP, "version" = "version" + 1
  WHERE "listingId" = v_listing."id" AND "id" <> v_offer."id" AND "status" = 'SENT';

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

COMMIT;
