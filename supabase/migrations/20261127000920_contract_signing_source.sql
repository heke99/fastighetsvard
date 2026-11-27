BEGIN;

ALTER TABLE public."ContractVersion" ADD COLUMN "sourceAssets" jsonb;

CREATE FUNCTION public.guard_contract_source_assets()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $function$
BEGIN
  IF OLD."sourceAssets" IS NOT NULL AND (TG_OP = 'DELETE'
    OR NEW."sourceAssets" IS DISTINCT FROM OLD."sourceAssets"
    OR NEW."documentHash" IS DISTINCT FROM OLD."documentHash"
    OR NEW."content" IS DISTINCT FROM OLD."content"
    OR NEW."contractId" IS DISTINCT FROM OLD."contractId"
    OR NEW."versionNumber" IS DISTINCT FROM OLD."versionNumber") THEN
    RAISE EXCEPTION 'contract_source_is_immutable' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER "ContractVersion_source_assets_immutable"
BEFORE UPDATE OR DELETE ON public."ContractVersion"
FOR EACH ROW EXECUTE FUNCTION public.guard_contract_source_assets();
REVOKE ALL ON FUNCTION public.guard_contract_source_assets() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_contract_source_assets() TO service_role;

CREATE FUNCTION public.publish_contract_signing_source(
  p_organization_id text, p_contract_id text, p_actor_user_id text, p_assets jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp
AS $function$
DECLARE
  v_contract public."Contract"%ROWTYPE;
  v_version public."ContractVersion"%ROWTYPE;
  v_session_id text := gen_random_uuid()::text;
  v_version_id text := gen_random_uuid()::text;
  v_content jsonb;
  v_hash text;
  v_expiry timestamp := CURRENT_TIMESTAMP + INTERVAL '14 days';
BEGIN
  PERFORM public.assert_service_role();
  SELECT * INTO v_contract FROM public."Contract"
  WHERE "organizationId" = p_organization_id AND "id" = p_contract_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'contract_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_contract."status" NOT IN ('APPROVED', 'SENT_FOR_SIGNING') OR EXISTS (
    SELECT 1 FROM public."ContractSignature" WHERE "contractId" = p_contract_id
  ) THEN RAISE EXCEPTION 'contract_source_cannot_be_changed' USING ERRCODE = '55000'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public."User" WHERE "organizationId" = p_organization_id
      AND "id" = p_actor_user_id AND "isActive"
  ) THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public."ContractParty" WHERE "contractId" = p_contract_id
      AND "role" IN ('TENANT','CO_TENANT') AND "requiredSignature" AND "signedAt" IS NULL
  ) THEN RAISE EXCEPTION 'contract_party_not_signable' USING ERRCODE = 'P0001'; END IF;
  IF jsonb_typeof(p_assets) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'contract_source_invalid' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_assets) NOT BETWEEN 1 AND 5 OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_assets) a
    WHERE jsonb_typeof(a.value) IS DISTINCT FROM 'object'
      OR COALESCE(a.value->>'sha256', '') !~ '^[0-9a-f]{64}$'
      OR COALESCE(char_length(a.value->>'name'), 0) NOT BETWEEN 1 AND 180
      OR split_part(COALESCE(a.value->>'key', ''), '/', 1) <> p_organization_id
      OR split_part(COALESCE(a.value->>'key', ''), '/', 2) <> p_contract_id
      OR split_part(COALESCE(a.value->>'key', ''), '/', 3) !~ '^[0-9a-f-]{36}\.pdf$'
      OR cardinality(string_to_array(a.value->>'key', '/')) IS DISTINCT FROM 3
  ) THEN RAISE EXCEPTION 'contract_source_invalid' USING ERRCODE = '22023'; END IF;

  SELECT * INTO v_version FROM public."ContractVersion"
  WHERE "contractId" = p_contract_id ORDER BY "versionNumber" DESC LIMIT 1;
  v_content := COALESCE(v_version."content", jsonb_build_object(
    'contractNumber', v_contract."contractNumber", 'unitId', v_contract."unitId",
    'type', v_contract."type", 'rent', v_contract."rent", 'startDate', v_contract."startDate",
    'endDate', v_contract."endDate", 'deposit', v_contract."deposit",
    'noticePeriodMonths', v_contract."noticePeriodMonths"));
  v_hash := encode(digest(convert_to(jsonb_build_object(
    'contractId', p_contract_id, 'versionId', v_version_id, 'content', v_content, 'assets', p_assets
  )::text, 'UTF8'), 'sha256'), 'hex');

  -- Verification locks the session before the contract. A busy session must
  -- finish first; fail without waiting while we hold the contract lock.
  PERFORM 1 FROM public."SigningSession"
  WHERE "contractId" = p_contract_id AND "status" = 'OPEN' FOR UPDATE NOWAIT;
  IF EXISTS (SELECT 1 FROM public."Reservation" WHERE "contractId" = p_contract_id AND "status" = 'ACTIVE'
             AND "expiresAt" <= CURRENT_TIMESTAMP) THEN
    RAISE EXCEPTION 'signing_session_not_open' USING ERRCODE = 'P0001';
  END IF;
  SELECT LEAST(v_expiry, MIN("expiresAt")) INTO v_expiry FROM public."Reservation"
  WHERE "contractId" = p_contract_id AND "status" = 'ACTIVE';

  INSERT INTO public."ContractVersion"
    ("id","contractId","versionNumber","content","documentHash","createdByUserId","sourceAssets")
  VALUES (v_version_id, p_contract_id, COALESCE(v_version."versionNumber", 0) + 1,
    v_content, v_hash, p_actor_user_id, p_assets);
  UPDATE public."SigningSession" SET "status" = 'CANCELLED'
  WHERE "contractId" = p_contract_id AND "status" = 'OPEN';
  INSERT INTO public."SigningSession" ("id","organizationId","contractId","contractVersionId","expiresAt")
  VALUES (v_session_id, p_organization_id, p_contract_id, v_version_id, v_expiry);
  UPDATE public."Contract" SET "status" = 'SENT_FOR_SIGNING', "version" = "version" + 1
  WHERE "id" = p_contract_id;
  INSERT INTO public."ContractStatusEvent" ("contractId","fromStatus","toStatus","comment","changedByUserId")
  VALUES (p_contract_id, v_contract."status", 'SENT_FOR_SIGNING', 'Avtalsfil och bilagor fastställda', p_actor_user_id);
  INSERT INTO public."Notification" ("organizationId","personId","eventType","title","body")
  SELECT DISTINCT p_organization_id, cp."personId", 'contract_source_ready', 'Avtal att läsa och signera',
    'Öppna avtalet och dess bilagor på Mina sidor.'
  FROM public."ContractParty" cp WHERE cp."contractId" = p_contract_id AND cp."requiredSignature";
  PERFORM public.write_audit_event(p_organization_id, 'contract_source_published', 'contract_version', v_version_id,
    NULL, jsonb_build_object('contractId', p_contract_id, 'documentHash', v_hash), 'user', p_actor_user_id);
  RETURN jsonb_build_object('versionId', v_version_id, 'documentHash', v_hash);
END;
$function$;
REVOKE ALL ON FUNCTION public.publish_contract_signing_source(text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.publish_contract_signing_source(text,text,text,jsonb) TO service_role;

CREATE FUNCTION public.current_contract_signing_source(p_contract_id text)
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
    AND v."sourceAssets" IS NOT NULL AND s."status" IN ('OPEN','COMPLETED')
    AND NOT EXISTS (SELECT 1 FROM public."ContractVersion" n
                    WHERE n."contractId" = c."id" AND n."versionNumber" > v."versionNumber")
  ORDER BY s."createdAt" DESC, s."id" LIMIT 1
$function$;
REVOKE ALL ON FUNCTION public.current_contract_signing_source(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_contract_signing_source(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_signing_challenge(
  p_contract_id text,
  p_person_id text,
  p_code_hash text,
  p_destination_hash text,
  p_expires_at timestamp
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_contract public."Contract"%ROWTYPE;
  v_session public."SigningSession"%ROWTYPE;
  v_version public."ContractVersion"%ROWTYPE;
  v_user public."User"%ROWTYPE;
  v_party public."ContractParty"%ROWTYPE;
  v_id text := gen_random_uuid()::text;
BEGIN
  IF p_expires_at <= CURRENT_TIMESTAMP
     OR p_expires_at > CURRENT_TIMESTAMP + INTERVAL '15 minutes' THEN
    RAISE EXCEPTION 'signing_challenge_expiry_invalid' USING ERRCODE = '22007';
  END IF;
  IF NULLIF(trim(p_code_hash), '') IS NULL OR NULLIF(trim(p_destination_hash), '') IS NULL THEN
    RAISE EXCEPTION 'signing_challenge_hashes_required' USING ERRCODE = '22023';
  END IF;
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'service_role_required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_contract FROM public."Contract" WHERE "id" = p_contract_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'contract_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_contract."status" NOT IN ('SENT_FOR_SIGNING','PARTIALLY_SIGNED') THEN
    RAISE EXCEPTION 'contract_not_open_for_signing' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_party FROM public."ContractParty"
  WHERE "contractId" = p_contract_id AND "personId" = p_person_id AND "requiredSignature" = true
  FOR UPDATE;
  IF NOT FOUND OR v_party."signedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'contract_party_not_signable' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_user FROM public."User"
  WHERE "personId" = p_person_id AND "organizationId" = v_contract."organizationId" AND "isActive" = true
  FOR UPDATE;
  IF NOT FOUND OR v_user."emailVerifiedAt" IS NULL THEN
    RAISE EXCEPTION 'verified_email_required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_session FROM public."SigningSession"
  WHERE "contractId" = p_contract_id AND "status" = 'OPEN' AND "expiresAt" > CURRENT_TIMESTAMP
  ORDER BY "createdAt" DESC
  LIMIT 1
  FOR UPDATE NOWAIT;
  IF NOT FOUND THEN RAISE EXCEPTION 'open_signing_session_missing' USING ERRCODE = 'P0002'; END IF;

  SELECT * INTO v_version FROM public."ContractVersion" WHERE "id" = v_session."contractVersionId";
  IF NOT FOUND OR v_version."documentHash" IS NULL THEN
    RAISE EXCEPTION 'signable_document_hash_missing' USING ERRCODE = 'P0001';
  END IF;

  IF v_version."sourceAssets" IS NULL OR EXISTS (
    SELECT 1 FROM public."ContractVersion" n
    WHERE n."contractId" = p_contract_id AND n."versionNumber" > v_version."versionNumber"
  ) THEN RAISE EXCEPTION 'contract_signing_source_required' USING ERRCODE = 'P0001'; END IF;

  UPDATE public."SigningChallenge"
  SET "cancelledAt" = CURRENT_TIMESTAMP
  WHERE "signingSessionId" = v_session."id"
    AND "personId" = p_person_id
    AND "verifiedAt" IS NULL
    AND "cancelledAt" IS NULL
    AND "pendingDelivery";

  INSERT INTO public."SigningChallenge" (
    "id", "organizationId", "signingSessionId", "contractId", "contractVersionId",
    "personId", "destinationHash", "codeHash", "expiresAt", "pendingDelivery"
  ) VALUES (
    v_id, v_contract."organizationId", v_session."id", p_contract_id,
    v_session."contractVersionId", p_person_id, p_destination_hash, p_code_hash, p_expires_at, true
  );

  INSERT INTO public."AuditEvent" (
    "organizationId", "userId", "actorType", "actorId", "action", "entityType", "entityId", "after"
  ) VALUES (
    v_contract."organizationId", v_user."id", 'system', 'signing_challenge',
    'signing_challenge_created', 'signing_challenge', v_id,
    jsonb_build_object('contractId', p_contract_id, 'personId', p_person_id,
      'contractVersionId', v_session."contractVersionId", 'expiresAt', p_expires_at)
  );

  RETURN jsonb_build_object(
    'challengeId', v_id,
    'signingSessionId', v_session."id",
    'contractVersionId', v_session."contractVersionId",
    'documentHash', v_version."documentHash",
    'email', v_user."email",
    'expiresAt', p_expires_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.record_contract_signature(
  p_signing_session_id text,
  p_person_id text,
  p_document_hash text,
  p_authentication_method text,
  p_provider_reference text DEFAULT NULL,
  p_ip text DEFAULT NULL,
  p_user_agent text DEFAULT NULL,
  p_evidence jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_session public."SigningSession"%ROWTYPE;
  v_version public."ContractVersion"%ROWTYPE;
  v_party public."ContractParty"%ROWTYPE;
  v_signature_id text := gen_random_uuid()::text;
  v_remaining integer;
  v_new_status public."ContractStatus";
  v_old_status public."ContractStatus";
BEGIN
  IF auth.role() <> 'service_role' AND public.current_app_person_id() IS DISTINCT FROM p_person_id THEN
    RAISE EXCEPTION 'person_mismatch' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_session FROM public."SigningSession" WHERE "id" = p_signing_session_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'signing_session_not_found' USING ERRCODE = 'P0002'; END IF;
  IF auth.role() <> 'service_role' AND public.current_app_organization_id() IS DISTINCT FROM v_session."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;
  IF v_session."status" <> 'OPEN' OR v_session."expiresAt" <= CURRENT_TIMESTAMP THEN
    RAISE EXCEPTION 'signing_session_not_open' USING ERRCODE = 'P0001';
  END IF;
  SELECT c."status" INTO v_old_status FROM public."Contract" c
  WHERE c."id" = v_session."contractId" FOR UPDATE;
  IF v_old_status NOT IN ('SENT_FOR_SIGNING', 'PARTIALLY_SIGNED') THEN
    RAISE EXCEPTION 'contract_not_open_for_signing' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_version FROM public."ContractVersion" WHERE "id" = v_session."contractVersionId";
  IF v_version."sourceAssets" IS NULL OR EXISTS (
    SELECT 1 FROM public."ContractVersion" n
    WHERE n."contractId" = v_session."contractId" AND n."versionNumber" > v_version."versionNumber"
  ) THEN RAISE EXCEPTION 'contract_signing_source_required' USING ERRCODE = 'P0001'; END IF;
  IF v_version."documentHash" IS DISTINCT FROM p_document_hash THEN
    RAISE EXCEPTION 'document_hash_mismatch' USING ERRCODE = '22000';
  END IF;
  SELECT * INTO v_party FROM public."ContractParty"
  WHERE "contractId" = v_session."contractId" AND "personId" = p_person_id AND "requiredSignature" = true
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'contract_party_not_found' USING ERRCODE = 'P0002'; END IF;

  INSERT INTO public."ContractSignature" (
    "id", "organizationId", "signingSessionId", "contractId", "contractVersionId",
    "contractPartyId", "personId", "authUserId", "documentHash", "authenticationMethod",
    "providerReference", "ip", "userAgent", "evidence"
  ) VALUES (
    v_signature_id, v_session."organizationId", v_session."id", v_session."contractId", v_session."contractVersionId",
    v_party."id", p_person_id, auth.uid(), p_document_hash, p_authentication_method,
    p_provider_reference, p_ip, p_user_agent, p_evidence
  );

  UPDATE public."ContractParty"
  SET "signedAt" = CURRENT_TIMESTAMP, "signatureMethod" = p_authentication_method
  WHERE "id" = v_party."id";

  SELECT count(*) INTO v_remaining
  FROM public."ContractParty" cp
  WHERE cp."contractId" = v_session."contractId"
    AND cp."requiredSignature" = true
    AND cp."role" <> 'LANDLORD'
    AND NOT EXISTS (
      SELECT 1 FROM public."ContractSignature" cs
      WHERE cs."signingSessionId" = v_session."id" AND cs."contractPartyId" = cp."id"
    );
  v_new_status := CASE WHEN v_remaining = 0 THEN 'SIGNED'::public."ContractStatus" ELSE 'PARTIALLY_SIGNED'::public."ContractStatus" END;
  UPDATE public."Contract" SET "status" = v_new_status, "version" = "version" + 1 WHERE "id" = v_session."contractId";
  INSERT INTO public."ContractStatusEvent" ("contractId", "fromStatus", "toStatus", "comment")
  VALUES (v_session."contractId", v_old_status, v_new_status, 'Verifierad signatur registrerad');
  IF v_remaining = 0 THEN
    UPDATE public."SigningSession" SET "status" = 'COMPLETED', "completedAt" = CURRENT_TIMESTAMP WHERE "id" = v_session."id";
  END IF;
  PERFORM public.write_audit_event(v_session."organizationId", 'contract_signature_recorded', 'contract_signature', v_signature_id,
    NULL, jsonb_build_object('contractId', v_session."contractId", 'personId', p_person_id,
      'documentHash', p_document_hash, 'authenticationMethod', p_authentication_method), 'person', p_person_id);
  RETURN jsonb_build_object('signatureId', v_signature_id, 'contractId', v_session."contractId", 'status', v_new_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_signing_challenge(
  p_challenge_id text,
  p_person_id text,
  p_code_hash text,
  p_ip text DEFAULT NULL,
  p_user_agent text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_challenge public."SigningChallenge"%ROWTYPE;
  v_version public."ContractVersion"%ROWTYPE;
  v_result jsonb;
BEGIN
  IF auth.role() <> 'service_role' AND public.current_app_person_id() IS DISTINCT FROM p_person_id THEN
    RAISE EXCEPTION 'person_mismatch' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_challenge
  FROM public."SigningChallenge"
  WHERE "id" = p_challenge_id AND "personId" = p_person_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'signing_challenge_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_challenge."verifiedAt" IS NOT NULL THEN
    SELECT jsonb_build_object(
      'signatureId', cs."id", 'contractId', cs."contractId", 'status', c."status",
      'ok', true, 'challengeId', p_challenge_id, 'authenticationMethod', 'email_otp', 'isReplay', true
    ) INTO v_result
    FROM public."ContractSignature" cs
    JOIN public."Contract" c ON c."id" = cs."contractId"
    WHERE cs."providerReference" = p_challenge_id AND cs."personId" = p_person_id
    ORDER BY cs."signedAt" DESC, cs."id" LIMIT 1;
    IF v_result IS NOT NULL THEN RETURN v_result; END IF;
    RAISE EXCEPTION 'signing_challenge_already_used' USING ERRCODE = '23505';
  END IF;
  IF v_challenge."pendingDelivery" OR v_challenge."cancelledAt" IS NOT NULL THEN RAISE EXCEPTION 'signing_challenge_cancelled' USING ERRCODE = 'P0001'; END IF;
  IF v_challenge."expiresAt" <= CURRENT_TIMESTAMP THEN RAISE EXCEPTION 'signing_challenge_expired' USING ERRCODE = 'P0001'; END IF;
  IF v_challenge."attemptCount" >= v_challenge."maxAttempts" THEN RAISE EXCEPTION 'signing_challenge_locked' USING ERRCODE = '42501'; END IF;

  UPDATE public."SigningChallenge"
  SET "attemptCount" = "attemptCount" + 1
  WHERE "id" = p_challenge_id
  RETURNING * INTO v_challenge;

  -- Expected verification failures are returned rather than raised. Raising
  -- would roll back attemptCount and make the lockout ineffective.
  IF v_challenge."codeHash" IS DISTINCT FROM p_code_hash THEN
    IF v_challenge."attemptCount" >= v_challenge."maxAttempts" THEN
      RETURN jsonb_build_object('ok', false, 'error', 'signing_challenge_locked', 'attemptsRemaining', 0);
    END IF;
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'invalid_signing_code',
      'attemptsRemaining', v_challenge."maxAttempts" - v_challenge."attemptCount"
    );
  END IF;

  SELECT * INTO v_version FROM public."ContractVersion" WHERE "id" = v_challenge."contractVersionId";
  IF NOT FOUND OR v_version."documentHash" IS NULL THEN RAISE EXCEPTION 'contract_version_not_signable' USING ERRCODE = 'P0001'; END IF;

  UPDATE public."SigningChallenge" SET "verifiedAt" = CURRENT_TIMESTAMP WHERE "id" = p_challenge_id;

  v_result := public.record_contract_signature(
    v_challenge."signingSessionId",
    p_person_id,
    v_version."documentHash",
    'email_otp',
    p_challenge_id,
    p_ip,
    p_user_agent,
    jsonb_build_object(
      'challengeId', p_challenge_id,
      'channel', v_challenge."channel",
      'destinationHash', v_challenge."destinationHash",
      'verifiedAt', CURRENT_TIMESTAMP
    )
  );
  RETURN v_result || jsonb_build_object('ok', true, 'challengeId', p_challenge_id, 'authenticationMethod', 'email_otp');
END;
$$;

CREATE FUNCTION public.verify_contract_source_signing_challenge(
  p_challenge_id text, p_contract_id text, p_document_hash text, p_code_hash text,
  p_ip text DEFAULT NULL, p_user_agent text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
  v_person_id text := public.current_app_person_id();
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public."SigningChallenge" ch
    JOIN public."SigningSession" s ON s."id" = ch."signingSessionId"
    JOIN public."ContractVersion" v ON v."id" = ch."contractVersionId" AND v."contractId" = ch."contractId"
    WHERE ch."id" = p_challenge_id AND ch."contractId" = p_contract_id AND ch."personId" = v_person_id
      AND ch."organizationId" = public.current_app_organization_id()
      AND s."contractVersionId" = v."id" AND v."sourceAssets" IS NOT NULL
      AND v."documentHash" = p_document_hash
  ) THEN RAISE EXCEPTION 'contract_signing_source_required' USING ERRCODE = 'P0001'; END IF;
  RETURN public.verify_signing_challenge(p_challenge_id, v_person_id, p_code_hash, p_ip, p_user_agent);
END;
$function$;
REVOKE ALL ON FUNCTION public.verify_contract_source_signing_challenge(text,text,text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_contract_source_signing_challenge(text,text,text,text,text,text) TO authenticated;

COMMIT;
