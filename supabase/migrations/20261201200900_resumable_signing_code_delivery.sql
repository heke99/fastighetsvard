BEGIN;

ALTER TABLE public."SigningChallenge"
  ADD COLUMN "deliveryOperationId" uuid,
  ADD COLUMN "deliveryRetryAt" timestamp;
CREATE UNIQUE INDEX "SigningChallenge_delivery_operation" ON public."SigningChallenge"
  ("contractId", "personId", "deliveryOperationId") WHERE "deliveryOperationId" IS NOT NULL;

CREATE FUNCTION public.begin_resumable_signing_delivery(
  p_contract_id text, p_person_id text, p_document_hash text,
  p_operation_id uuid, p_code_hash text, p_destination_hash text, p_expires_at timestamp
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_contract public."Contract"%ROWTYPE;
  v_challenge public."SigningChallenge"%ROWTYPE;
  v_user public."User"%ROWTYPE;
  v_limit jsonb;
  v_result jsonb;
BEGIN
  PERFORM public.assert_service_role();
  IF p_operation_id IS NULL OR NULLIF(p_document_hash, '') IS NULL THEN
    RAISE EXCEPTION 'signing_delivery_operation_required' USING ERRCODE = '22023';
  END IF;

  -- This is the same contract lock the existing creation command takes.
  SELECT * INTO v_contract FROM public."Contract" WHERE id = p_contract_id FOR UPDATE;
  IF NOT FOUND OR v_contract.status NOT IN ('SENT_FOR_SIGNING', 'PARTIALLY_SIGNED') THEN
    RAISE EXCEPTION 'contract_not_open_for_signing' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_user FROM public."User"
  WHERE "personId" = p_person_id AND "organizationId" = v_contract."organizationId"
    AND "isActive" AND "emailVerifiedAt" IS NOT NULL;
  IF NOT FOUND OR encode(extensions.digest(convert_to(lower(btrim(v_user.email)), 'UTF8'), 'sha256'), 'hex')
    IS DISTINCT FROM p_destination_hash THEN
    RAISE EXCEPTION 'verified_email_required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_challenge FROM public."SigningChallenge"
  WHERE "contractId" = p_contract_id AND "personId" = p_person_id AND "deliveryOperationId" = p_operation_id
  FOR UPDATE;
  IF FOUND THEN
    IF v_challenge."cancelledAt" IS NOT NULL OR v_challenge."verifiedAt" IS NOT NULL
       OR v_challenge."expiresAt" <= CURRENT_TIMESTAMP
       OR v_challenge."codeHash" IS DISTINCT FROM p_code_hash
       OR v_challenge."destinationHash" IS DISTINCT FROM p_destination_hash
       OR NOT EXISTS (
         SELECT 1 FROM public."SigningSession" s
         JOIN public."ContractVersion" cv ON cv.id = s."contractVersionId"
         WHERE s.id = v_challenge."signingSessionId" AND s.status = 'OPEN'
           AND s."expiresAt" > CURRENT_TIMESTAMP AND cv."documentHash" = p_document_hash
       )
       OR NOT EXISTS (
         SELECT 1 FROM public."ContractParty" p
         WHERE p."contractId" = p_contract_id AND p."personId" = p_person_id
           AND p."requiredSignature" AND p."signedAt" IS NULL
       ) THEN
      RETURN jsonb_build_object('restartRequired', true);
    END IF;
    RETURN jsonb_build_object(
      'challengeId', v_challenge.id, 'signingSessionId', v_challenge."signingSessionId",
      'contractVersionId', v_challenge."contractVersionId", 'documentHash', p_document_hash,
      'email', v_user.email, 'expiresAt', v_challenge."expiresAt",
      'deliveryConfirmed', NOT v_challenge."pendingDelivery"
    ) || CASE WHEN v_challenge."deliveryRetryAt" IS NOT NULL
      THEN jsonb_build_object('retryAt', v_challenge."deliveryRetryAt") ELSE '{}'::jsonb END;
  END IF;

  v_limit := public.consume_rate_limit('signing_otp_issue', p_person_id, 5, 600);
  IF (v_limit->>'allowed')::boolean IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('rateLimited', true, 'retryAt', v_limit->>'resetAt');
  END IF;
  v_result := public.create_signing_challenge(p_contract_id, p_person_id, p_code_hash, p_destination_hash, p_expires_at::timestamp(3));
  IF v_result->>'documentHash' IS DISTINCT FROM p_document_hash THEN
    RAISE EXCEPTION 'contract_signing_source_changed' USING ERRCODE = 'PT409';
  END IF;
  UPDATE public."SigningChallenge"
  SET "deliveryOperationId" = p_operation_id,
      "deliveryRetryAt" = CASE WHEN (v_limit->>'remaining')::integer = 0 THEN (v_limit->>'resetAt')::timestamp END
  WHERE id = v_result->>'challengeId';
  RETURN v_result || jsonb_build_object('deliveryConfirmed', false)
    || CASE WHEN (v_limit->>'remaining')::integer = 0 THEN jsonb_build_object('retryAt', v_limit->>'resetAt') ELSE '{}'::jsonb END;
END;
$function$;
REVOKE ALL ON FUNCTION public.begin_resumable_signing_delivery(text,text,text,uuid,text,text,timestamp) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_resumable_signing_delivery(text,text,text,uuid,text,text,timestamp) TO service_role;

COMMIT;
