BEGIN;

CREATE INDEX "Reservation_active_expiry" ON public."Reservation" ("expiresAt", id)
WHERE status = 'ACTIVE';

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
  UPDATE public."Unit" u
  SET status = CASE WHEN EXISTS (
      SELECT 1 FROM public."Listing" l
      WHERE l."unitId" = u.id AND l."organizationId" = p_organization_id AND l.status = 'PUBLISHED'
    ) THEN 'PUBLISHED'::public."UnitStatus" ELSE 'NOT_PUBLISHED'::public."UnitStatus" END
  WHERE u.id = p_unit_id AND u."organizationId" = p_organization_id AND u.status IN ('RESERVED', 'CONTRACT_SENT')
    AND NOT EXISTS (
      SELECT 1 FROM public."Reservation" r
      WHERE r."unitId" = u.id AND r."organizationId" = p_organization_id AND r.status = 'ACTIVE'
    )
    AND NOT EXISTS (
      SELECT 1 FROM public."Contract" c
      WHERE c."unitId" = u.id AND c."organizationId" = p_organization_id
        AND c.status IN ('SENT_FOR_SIGNING', 'PARTIALLY_SIGNED', 'SIGNED', 'ACTIVE', 'TERMINATED')
        AND (c."endDate" IS NULL OR c."endDate"::date >= (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date)
    );
  PERFORM public.write_audit_event(p_organization_id, 'unsigned_rental_reservation_expired',
    'contract', v_contract_id, jsonb_build_object('status', 'SENT_FOR_SIGNING'),
    jsonb_build_object('status', 'RESCINDED', 'reservationId', v_reservation_id));
END;
$function$;

REVOKE ALL ON FUNCTION public.expire_unsigned_rental_reservation(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_unsigned_rental_reservation(text,text) TO service_role;

CREATE FUNCTION public.reconcile_unsigned_rental_reservations(p_limit integer)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_candidate record;
  v_checked integer := 0;
  v_expired integer := 0;
  v_review integer;
BEGIN
  PERFORM public.assert_service_role();
  FOR v_candidate IN
    SELECT r.id, r."unitId", r."organizationId"
    FROM public."Reservation" r
    JOIN public."Contract" c ON c.id = r."contractId" AND c."organizationId" = r."organizationId"
    WHERE r.status = 'ACTIVE' AND r."expiresAt" <= CURRENT_TIMESTAMP AND c.status = 'SENT_FOR_SIGNING'
      AND EXISTS (
        SELECT 1 FROM public."SigningSession" s
        WHERE s."contractId" = c.id AND s.status = 'OPEN' AND s."expiresAt" <= CURRENT_TIMESTAMP
      )
      AND NOT EXISTS (
        SELECT 1 FROM public."SigningSession" s
        WHERE s."contractId" = c.id AND s.status = 'OPEN' AND s."expiresAt" > CURRENT_TIMESTAMP
      )
      AND NOT EXISTS (SELECT 1 FROM public."ContractSignature" cs WHERE cs."contractId" = c.id)
      AND NOT EXISTS (
        SELECT 1 FROM public."ContractParty" cp WHERE cp."contractId" = c.id AND cp."signedAt" IS NOT NULL
      )
    ORDER BY r."expiresAt", r.id
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 1), 1), 50)
  LOOP
    v_checked := v_checked + 1;
    IF NOT pg_try_advisory_xact_lock(hashtextextended('rental_offer_unit:' || v_candidate."unitId", 0)) THEN
      CONTINUE;
    END IF;
    PERFORM 1 FROM public."Unit"
    WHERE id = v_candidate."unitId" AND "organizationId" = v_candidate."organizationId"
    FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN CONTINUE; END IF;
    PERFORM public.expire_unsigned_rental_reservation(v_candidate."organizationId", v_candidate."unitId");
    IF EXISTS (SELECT 1 FROM public."Reservation" WHERE id = v_candidate.id AND status = 'EXPIRED') THEN
      v_expired := v_expired + 1;
    END IF;
  END LOOP;

  -- Keep partially signed reservations in the existing manual signing workflow.
  SELECT count(*) INTO v_review
  FROM public."Reservation" r
  JOIN public."Contract" c ON c.id = r."contractId" AND c."organizationId" = r."organizationId"
  WHERE r.status = 'ACTIVE' AND r."expiresAt" <= CURRENT_TIMESTAMP
    AND (c.status = 'PARTIALLY_SIGNED' OR (
      c.status = 'SENT_FOR_SIGNING' AND (
        EXISTS (SELECT 1 FROM public."ContractSignature" cs WHERE cs."contractId" = c.id)
        OR EXISTS (SELECT 1 FROM public."ContractParty" cp WHERE cp."contractId" = c.id AND cp."signedAt" IS NOT NULL)
      )
    ));

  RETURN jsonb_build_object('checked', v_checked, 'expired', v_expired, 'requiresReview', v_review);
END;
$function$;
REVOKE ALL ON FUNCTION public.reconcile_unsigned_rental_reservations(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_unsigned_rental_reservations(integer) TO service_role;

COMMIT;
