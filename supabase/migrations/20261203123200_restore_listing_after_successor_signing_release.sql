BEGIN;

-- Both signing exits release workflow-owned status while preserving the standing tenancy.
-- The catalog still decides whether that tenancy permits the advertised future move-in date.
CREATE FUNCTION public.restore_rental_unit_after_signing_release(p_organization_id text, p_unit_id text)
RETURNS void
LANGUAGE sql
SET search_path = pg_catalog, public, pg_temp
AS $function$
  UPDATE public."Unit" u
  SET status = CASE
    WHEN EXISTS (
      SELECT 1 FROM public."Contract" c
      WHERE c."organizationId" = p_organization_id AND c."unitId" = p_unit_id
        AND c.status IN ('ACTIVE', 'TERMINATED')
    ) THEN 'RENTED'::public."UnitStatus"
    WHEN EXISTS (
      SELECT 1 FROM public."Listing" l
      WHERE l."organizationId" = p_organization_id AND l."unitId" = p_unit_id
        AND l.status = 'PUBLISHED'
        AND (l."applicationDeadline" IS NULL OR l."applicationDeadline" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'))
    ) THEN 'PUBLISHED'::public."UnitStatus"
    ELSE 'NOT_PUBLISHED'::public."UnitStatus"
  END
  WHERE u.id = p_unit_id AND u."organizationId" = p_organization_id
    AND u.status IN ('RESERVED', 'CONTRACT_SENT')
    AND NOT EXISTS (
      SELECT 1 FROM public."Reservation" r
      WHERE r."organizationId" = p_organization_id AND r."unitId" = p_unit_id AND r.status = 'ACTIVE'
    )
    AND NOT EXISTS (
      SELECT 1 FROM public."Contract" c
      WHERE c."organizationId" = p_organization_id AND c."unitId" = p_unit_id
        AND c.status IN ('SENT_FOR_SIGNING', 'PARTIALLY_SIGNED', 'SIGNED')
    );
$function$;

REVOKE ALL ON FUNCTION public.restore_rental_unit_after_signing_release(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.restore_rental_unit_after_signing_release(text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.expire_unsigned_rental_reservation(p_organization_id text, p_unit_id text)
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
  PERFORM 1 FROM public."Unit" WHERE id = p_unit_id AND "organizationId" = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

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
  PERFORM public.restore_rental_unit_after_signing_release(p_organization_id, p_unit_id);
  PERFORM public.write_audit_event(p_organization_id, 'unsigned_rental_reservation_expired',
    'contract', v_contract_id, jsonb_build_object('status', 'SENT_FOR_SIGNING'),
    jsonb_build_object('status', 'RESCINDED', 'reservationId', v_reservation_id));
END;
$function$;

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
  PERFORM public.restore_rental_unit_after_signing_release(v_org, v_contract."unitId");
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

COMMIT;
