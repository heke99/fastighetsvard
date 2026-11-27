BEGIN;

CREATE FUNCTION public.extend_partial_contract_signing(p_contract_id text, p_version_id text)
RETURNS timestamp
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_actor text := public.current_app_user_id();
  v_now timestamp := clock_timestamp() AT TIME ZONE 'UTC';
  v_deadline timestamp(3) := v_now + interval '7 days';
  v_session public."SigningSession"%ROWTYPE;
  v_unit_id text;
BEGIN
  IF v_actor IS NULL OR v_org IS NULL OR NOT public.app_has_permission('contracts:approve') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;

  -- The signer locks the session before the contract as well.
  SELECT s.* INTO v_session FROM public."SigningSession" s
  JOIN public."ContractVersion" v ON v.id = s."contractVersionId" AND v."contractId" = s."contractId"
  WHERE s."organizationId" = v_org AND s."contractId" = p_contract_id AND v.id = p_version_id
    AND s.status IN ('OPEN', 'EXPIRED') AND v."sourceAssets" IS NOT NULL
  ORDER BY s."expiresAt" DESC, s.id
  LIMIT 1 FOR UPDATE OF s NOWAIT;
  IF NOT FOUND OR v_session."expiresAt" > v_now THEN
    RAISE EXCEPTION 'expired_partial_signing_required' USING ERRCODE = '55000';
  END IF;

  SELECT c."unitId" INTO v_unit_id FROM public."Contract" c
  WHERE c.id = p_contract_id AND c."organizationId" = v_org AND c.status = 'PARTIALLY_SIGNED'
  FOR UPDATE NOWAIT;
  IF NOT FOUND OR EXISTS (
    SELECT 1 FROM public."ContractVersion" current_version
    JOIN public."ContractVersion" signed_version ON signed_version.id = p_version_id
    WHERE current_version."contractId" = p_contract_id AND current_version."versionNumber" > signed_version."versionNumber"
  ) OR NOT EXISTS (
    SELECT 1 FROM public."ContractSignature" cs
    WHERE cs."organizationId" = v_org AND cs."signingSessionId" = v_session.id
      AND cs."contractId" = p_contract_id AND cs."contractVersionId" = p_version_id
      AND cs."documentHash" = (SELECT "documentHash" FROM public."ContractVersion" WHERE id = p_version_id)
  ) OR EXISTS (
    SELECT 1 FROM public."SigningSession" other
    WHERE other."organizationId" = v_org AND other."contractId" = p_contract_id
      AND other.id <> v_session.id AND other.status = 'OPEN' AND other."expiresAt" > v_now
  ) THEN
    RAISE EXCEPTION 'expired_partial_signing_required' USING ERRCODE = '55000';
  END IF;

  UPDATE public."Reservation" SET "expiresAt" = greatest("expiresAt", v_deadline), "updatedAt" = v_now
  WHERE "organizationId" = v_org AND "contractId" = p_contract_id AND "unitId" = v_unit_id AND status = 'ACTIVE';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'active_reservation_required' USING ERRCODE = '55000';
  END IF;

  UPDATE public."SigningSession" SET status = 'OPEN', "expiresAt" = v_deadline WHERE id = v_session.id;
  PERFORM public.write_audit_event(v_org, 'partial_signing_deadline_extended', 'contract', p_contract_id,
    jsonb_build_object('expiresAt', v_session."expiresAt"),
    jsonb_build_object('expiresAt', v_deadline, 'sessionId', v_session.id, 'versionId', p_version_id),
    'user', v_actor);
  RETURN v_deadline;
END;
$function$;

REVOKE ALL ON FUNCTION public.extend_partial_contract_signing(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.extend_partial_contract_signing(text,text) TO authenticated, service_role;

COMMIT;
