BEGIN;

CREATE FUNCTION public.finalize_contract_signing_source(p_contract_id text, p_version_id text)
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
REVOKE ALL ON FUNCTION public.finalize_contract_signing_source(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_contract_signing_source(text,text) TO authenticated;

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
  IF auth.role() <> 'service_role' AND NOT public.app_has_permission('contracts:approve') THEN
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
  IF NOT FOUND AND EXISTS (SELECT 1 FROM public."Offer" WHERE "contractId" = p_contract_id) THEN
    RAISE EXCEPTION 'active_reservation_missing' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public."Contract"
  SET "status" = 'ACTIVE', "activatedAt" = CURRENT_TIMESTAMP, "version" = "version" + 1
  WHERE "id" = p_contract_id;
  UPDATE public."Reservation" SET "status" = 'CONVERTED' WHERE "id" = v_reservation."id";
  IF public.rental_period_is_current(v_contract."startDate", v_contract."endDate", NULL) THEN
    UPDATE public."Unit" SET "status" = 'RENTED' WHERE "id" = v_contract."unitId";
  END IF;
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

COMMIT;
