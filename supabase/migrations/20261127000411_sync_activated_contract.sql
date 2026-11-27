BEGIN;

CREATE OR REPLACE FUNCTION public.activate_signed_contract(
  p_contract_id text,
  p_idempotency_key text,
  p_request_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_contract public."Contract"%ROWTYPE;
  v_reservation public."Reservation"%ROWTYPE;
  v_listing_id text;
  v_idempotency record;
  v_response jsonb;
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.app_has_permission('contracts:activate') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_contract FROM public."Contract" WHERE "id" = p_contract_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'contract_not_found' USING ERRCODE = 'P0002'; END IF;
  IF auth.role() <> 'service_role' AND public.current_app_organization_id() IS DISTINCT FROM v_contract."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_idempotency FROM public.claim_idempotent_operation(
    v_contract."organizationId", 'user', COALESCE(public.current_app_user_id(), 'service_role'),
    'activate_signed_contract', p_idempotency_key, p_request_hash, 120
  );
  IF v_idempotency."isReplay" THEN RETURN v_idempotency."responseBody"; END IF;
  IF v_contract."status" <> 'SIGNED' THEN RAISE EXCEPTION 'contract_not_signed' USING ERRCODE = 'P0001'; END IF;
  IF v_contract."landlordCountersignedAt" IS NULL OR v_contract."finalDocumentHash" IS NULL OR v_contract."finalPdfStorageKey" IS NULL THEN
    RAISE EXCEPTION 'countersign_or_final_pdf_missing' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public."ContractParty" cp
    WHERE cp."contractId" = p_contract_id AND cp."requiredSignature" = true AND cp."role" <> 'LANDLORD'
      AND cp."signedAt" IS NULL
  ) THEN RAISE EXCEPTION 'required_signatures_missing' USING ERRCODE = 'P0001'; END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public."ContractVersion" cv
    JOIN public."EvidenceReport" er
      ON er."contractVersionId" = cv."id" AND er."contractId" = cv."contractId"
    WHERE cv."contractId" = p_contract_id
      AND cv."lockedAt" IS NOT NULL
      AND cv."finalPdfHash" = v_contract."finalDocumentHash"
      AND cv."finalPdfStorageKey" = v_contract."finalPdfStorageKey"
      AND er."documentHash" = cv."documentHash"
      AND er."finalPdfHash" = cv."finalPdfHash"
      AND NOT EXISTS (
        SELECT 1
        FROM public."ContractSignature" cs
        WHERE cs."contractId" = p_contract_id
          AND cs."contractVersionId" = cv."id"
          AND cs."documentHash" IS DISTINCT FROM cv."documentHash"
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public."ContractParty" cp
        WHERE cp."contractId" = p_contract_id
          AND cp."requiredSignature" = true
          AND cp."role" <> 'LANDLORD'
          AND NOT EXISTS (
            SELECT 1
            FROM public."ContractSignature" cs
            WHERE cs."contractId" = p_contract_id
              AND cs."contractVersionId" = cv."id"
              AND cs."contractPartyId" = cp."id"
              AND cs."documentHash" = cv."documentHash"
          )
      )
  ) THEN
    RAISE EXCEPTION 'signature_or_evidence_chain_invalid' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_reservation FROM public."Reservation"
  WHERE "contractId" = p_contract_id AND "status" = 'ACTIVE' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'active_reservation_missing' USING ERRCODE = 'P0001'; END IF;

  UPDATE public."Contract"
  SET "status" = 'ACTIVE', "activatedAt" = CURRENT_TIMESTAMP, "version" = "version" + 1
  WHERE "id" = p_contract_id;
  UPDATE public."Reservation" SET "status" = 'CONVERTED' WHERE "id" = v_reservation."id";
  UPDATE public."Unit" SET "status" = 'RENTED' WHERE "id" = v_contract."unitId";
  SELECT "listingId" INTO v_listing_id FROM public."Reservation" WHERE "id" = v_reservation."id";
  IF v_listing_id IS NOT NULL THEN
    UPDATE public."Listing" SET "status" = 'COMPLETED', "completedAt" = CURRENT_TIMESTAMP WHERE "id" = v_listing_id;
    UPDATE public."Offer" SET "status" = 'WITHDRAWN', "version" = "version" + 1
      WHERE "listingId" = v_listing_id AND "contractId" IS DISTINCT FROM p_contract_id AND "status" = 'SENT';
  END IF;
  INSERT INTO public."PersonRole" ("personId", "role")
  SELECT cp."personId", 'TENANT'
  FROM public."ContractParty" cp
  JOIN public."Person" p ON p."id" = cp."personId" AND p."organizationId" = v_contract."organizationId"
  WHERE cp."contractId" = p_contract_id AND cp."role" = 'TENANT'
  ON CONFLICT DO NOTHING;

  WITH previous AS (
    SELECT a."id", a."status"
    FROM public."Offer" o
    JOIN public."Application" a ON a."id" = o."applicationId" AND a."organizationId" = o."organizationId"
    WHERE o."id" = v_reservation."offerId" AND o."contractId" = p_contract_id
      AND o."organizationId" = v_contract."organizationId" AND o."status" = 'ACCEPTED'
      AND a."status" IN ('ACCEPTED', 'CONTRACT_SENT', 'CONTRACT_SIGNED')
    FOR UPDATE OF a
  ), closed AS (
    UPDATE public."Application" a
    SET "status" = 'CLOSED', "closedAt" = CURRENT_TIMESTAMP, "version" = a."version" + 1
    FROM previous
    WHERE a."id" = previous."id"
    RETURNING a."id", previous."status" AS "previousStatus"
  )
  INSERT INTO public."ApplicationStatusEvent" ("applicationId", "fromStatus", "toStatus", "comment", "changedByUserId")
  SELECT "id", "previousStatus", 'CLOSED', 'Avtal aktiverat', public.current_app_user_id()
  FROM closed;

  INSERT INTO public."ContractStatusEvent" ("contractId", "fromStatus", "toStatus", "comment", "changedByUserId")
  VALUES (p_contract_id, 'SIGNED', 'ACTIVE', 'Avtal aktiverat atomiskt', public.current_app_user_id());
  INSERT INTO public."MoveInCase" ("organizationId", "contractId", "unitId")
  VALUES (v_contract."organizationId", p_contract_id, v_contract."unitId")
  ON CONFLICT ("contractId") DO NOTHING;
  PERFORM public.enqueue_outbox_event(v_contract."organizationId", 'contract.activated', 'contract', p_contract_id,
    NULL, jsonb_build_object('contractId', p_contract_id, 'unitId', v_contract."unitId"), 'contract.activated:' || p_contract_id);
  PERFORM public.write_audit_event(v_contract."organizationId", 'contract_activated', 'contract', p_contract_id,
    jsonb_build_object('status', v_contract."status"), jsonb_build_object('status', 'ACTIVE'), 'user', public.current_app_user_id(), p_idempotency_key);
  v_response := jsonb_build_object('contractId', p_contract_id, 'status', 'ACTIVE', 'moveInCreated', true);
  PERFORM public.complete_idempotent_operation(v_idempotency."recordId", 200, v_response);
  RETURN v_response;
END;
$$;

CREATE OR REPLACE FUNCTION public.current_active_tenancy_summary()
RETURNS TABLE ("address" text, "city" text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  SELECT u."address", u."city"
  FROM public."ContractParty" cp
  JOIN public."Contract" c ON c."id" = cp."contractId"
  JOIN public."Unit" u ON u."id" = c."unitId" AND u."organizationId" = c."organizationId"
  CROSS JOIN (SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date AS today) AS local_date
  WHERE cp."personId" = public.current_app_person_id()
    AND c."organizationId" = public.current_app_organization_id()
    AND cp."role" IN ('TENANT', 'CO_TENANT')
    AND c."status" = 'ACTIVE'
    AND c."startDate"::date <= local_date.today
    AND (c."endDate" IS NULL OR c."endDate"::date >= local_date.today)
    AND NOT EXISTS (
      SELECT 1 FROM public."Termination" t
      WHERE t."contractId" = c."id" AND t."organizationId" = c."organizationId"
        AND t."status" IN ('CONFIRMED', 'INSPECTION_BOOKED', 'COMPLETED')
        AND t."effectiveEndDate"::date < local_date.today
    )
  ORDER BY c."activatedAt" DESC NULLS LAST, c."createdAt" DESC, c."id"
  LIMIT 1
$function$;

-- Repair already-activated cases with a matching converted reservation.
INSERT INTO public."PersonRole" ("personId", "role")
SELECT cp."personId", 'TENANT'
FROM public."ContractParty" cp
JOIN public."Contract" c ON c."id" = cp."contractId"
JOIN public."Person" p ON p."id" = cp."personId" AND p."organizationId" = c."organizationId"
WHERE cp."role" = 'TENANT' AND c."status" = 'ACTIVE'
ON CONFLICT DO NOTHING;

WITH previous AS (
  SELECT DISTINCT a."id", a."status"
  FROM public."Reservation" r
  JOIN public."Contract" c ON c."id" = r."contractId" AND c."organizationId" = r."organizationId"
  JOIN public."Offer" o ON o."id" = r."offerId" AND o."contractId" = c."id" AND o."organizationId" = c."organizationId"
  JOIN public."Application" a ON a."id" = o."applicationId" AND a."organizationId" = o."organizationId"
  WHERE r."status" = 'CONVERTED' AND c."status" = 'ACTIVE' AND o."status" = 'ACCEPTED'
    AND a."status" IN ('ACCEPTED', 'CONTRACT_SENT', 'CONTRACT_SIGNED')
), closed AS (
  UPDATE public."Application" a
  SET "status" = 'CLOSED', "closedAt" = CURRENT_TIMESTAMP, "version" = a."version" + 1
  FROM previous
  WHERE a."id" = previous."id" AND a."status" = previous."status"
  RETURNING a."id", previous."status" AS "previousStatus"
)
INSERT INTO public."ApplicationStatusEvent" ("applicationId", "fromStatus", "toStatus", "comment")
SELECT "id", "previousStatus", 'CLOSED', 'Slutförd efter tidigare avtalsaktivering'
FROM closed;

COMMIT;
