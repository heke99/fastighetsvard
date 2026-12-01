BEGIN;

CREATE TABLE public."ReservationRoundListing" (
  "reservationId" text NOT NULL REFERENCES public."Reservation"(id) ON DELETE CASCADE,
  "listingId" text NOT NULL REFERENCES public."Listing"(id) ON DELETE CASCADE,
  "webPublishedAt" timestamp,
  PRIMARY KEY ("reservationId", "listingId")
);
ALTER TABLE public."ReservationRoundListing" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."ReservationRoundListing" FROM PUBLIC, anon, authenticated, service_role;
CREATE INDEX "ReservationRoundListing_listing" ON public."ReservationRoundListing" ("listingId");

CREATE FUNCTION public.capture_reservation_round_listings()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  IF NEW."listingId" IS NULL OR NEW."offerId" IS NULL OR NEW.status <> 'ACTIVE' THEN
    RETURN NEW;
  END IF;
  -- Freeze the parallel public listings on the unit for the accepted
  -- contract's start. Keep explicitly scheduled later lettings out.
  INSERT INTO public."ReservationRoundListing" ("reservationId", "listingId", "webPublishedAt")
  SELECT NEW.id, l.id, publication."publishedAt"
  FROM public."Listing" l
  JOIN public."Contract" c ON c.id = NEW."contractId" AND c."organizationId" = NEW."organizationId"
  JOIN public."Unit" u ON u.id = l."unitId" AND u."organizationId" = l."organizationId"
  LEFT JOIN LATERAL (
    SELECT max(p."publishedAt") AS "publishedAt"
    FROM public."ListingPublication" p WHERE p."listingId" = l.id AND p.channel = 'web'
  ) publication ON true
  WHERE l."organizationId" = NEW."organizationId" AND l."unitId" = NEW."unitId"
    AND (l.id = NEW."listingId" OR (
      l.status = 'PUBLISHED' AND l.category IN ('RENTAL', 'COMMERCIAL')
      AND (l."publishAt" IS NULL OR l."publishAt" <= CURRENT_TIMESTAMP)
      AND (l."applicationDeadline" IS NULL OR l."applicationDeadline" > CURRENT_TIMESTAMP)
      AND (COALESCE(l."moveInDate", u."availableFrom") IS NULL
        OR COALESCE(l."moveInDate", u."availableFrom")::date <= c."startDate"::date)
    ));
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.capture_reservation_round_listings() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.capture_reservation_round_listings() TO service_role;
CREATE TRIGGER reservation_round_listings AFTER INSERT ON public."Reservation"
FOR EACH ROW EXECUTE FUNCTION public.capture_reservation_round_listings();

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
  v_unit_id text;
  v_organization_id text;
  v_recipient record;
  v_idempotency record;
  v_response jsonb;
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.app_has_permission('contracts:approve') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  SELECT "unitId", "organizationId" INTO v_unit_id, v_organization_id
  FROM public."Contract" WHERE id = p_contract_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'contract_not_found' USING ERRCODE = 'P0002'; END IF;
  IF auth.role() <> 'service_role' AND public.current_app_organization_id() IS DISTINCT FROM v_organization_id THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rental_offer_unit:' || v_unit_id, 0));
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
  IF v_reservation."listingId" IS NOT NULL THEN
    -- Lock before reading publication generations, including a publication
    -- completed by a concurrent transaction while activation was waiting.
    PERFORM 1 FROM public."Listing" l
    WHERE l."organizationId" = v_contract."organizationId" AND l."unitId" = v_contract."unitId"
      AND (l.id = v_reservation."listingId" OR EXISTS (
        SELECT 1 FROM public."ReservationRoundListing" rl
        WHERE rl."reservationId" = v_reservation.id AND rl."listingId" = l.id
      ))
    ORDER BY l.id FOR UPDATE;
    WITH round_listings AS (
      SELECT rl."listingId", rl."webPublishedAt", false AS legacy
      FROM public."ReservationRoundListing" rl WHERE rl."reservationId" = v_reservation.id
      UNION ALL
      SELECT v_reservation."listingId", NULL, true
      WHERE NOT EXISTS (SELECT 1 FROM public."ReservationRoundListing" WHERE "reservationId" = v_reservation.id)
    ), completed AS (
      UPDATE public."Listing" l
      SET status = 'COMPLETED', "completedAt" = CURRENT_TIMESTAMP
      FROM round_listings rl
      LEFT JOIN LATERAL (
        SELECT max(p."publishedAt") AS "publishedAt"
        FROM public."ListingPublication" p WHERE p."listingId" = rl."listingId" AND p.channel = 'web'
      ) web ON true
      WHERE l.id = rl."listingId" AND l."organizationId" = v_contract."organizationId"
        AND l."unitId" = v_contract."unitId" AND l.status IN ('PUBLISHED', 'PAUSED', 'UNPUBLISHED')
        AND (l."publishAt" IS NULL OR l."publishAt" <= v_reservation."createdAt")
        AND (l."moveInDate" IS NULL OR l."moveInDate"::date <= v_contract."startDate"::date)
        AND ((NOT rl.legacy AND web."publishedAt" IS NOT DISTINCT FROM rl."webPublishedAt")
          OR (rl.legacy AND (web."publishedAt" IS NULL OR web."publishedAt" <= v_reservation."createdAt")))
      RETURNING l.id
    ), ended_publications AS (
      UPDATE public."ListingPublication" p
      SET "unpublishedAt" = CURRENT_TIMESTAMP
      FROM completed
      WHERE p."listingId" = completed.id AND p."unpublishedAt" IS NULL
        AND p."publishedAt" <= v_reservation."createdAt"
      RETURNING p.id
    )
    UPDATE public."Offer" o
    SET status = 'WITHDRAWN', "respondedAt" = CURRENT_TIMESTAMP, version = o.version + 1
    FROM completed
    WHERE o."listingId" = completed.id AND o."organizationId" = v_contract."organizationId"
      AND o."contractId" IS DISTINCT FROM p_contract_id AND o.status = 'SENT'
      AND o."createdAt" <= v_reservation."createdAt";

    FOR v_recipient IN
      WITH previous AS (
        SELECT a.id, a.status
        FROM public."Application" a
        WHERE a."organizationId" = v_contract."organizationId" AND a."createdAt" <= v_reservation."createdAt"
          AND (a."listingId" = v_reservation."listingId" OR EXISTS (
            SELECT 1 FROM public."ReservationRoundListing" rl
            WHERE rl."reservationId" = v_reservation.id AND rl."listingId" = a."listingId"
          ))
          AND a.status IN ('SUBMITTED','RECEIVED','UNDER_REVIEW','NEEDS_SUPPLEMENT','QUALIFIED',
            'VIEWING_OFFERED','VIEWING_BOOKED','OFFER_SENT')
        FOR UPDATE
      ), closed AS (
        UPDATE public."Application" a
        SET status = 'CLOSED', "closedAt" = CURRENT_TIMESTAMP, version = a.version + 1
        FROM previous WHERE a.id = previous.id
        RETURNING a.id, previous.status AS "previousStatus"
      ), history AS (
        INSERT INTO public."ApplicationStatusEvent" ("applicationId", "fromStatus", "toStatus", comment, "changedByUserId")
        SELECT id, "previousStatus", 'CLOSED', 'Objektet hyrdes ut när ett annat avtal aktiverades.', public.current_app_user_id()
        FROM closed RETURNING "applicationId"
      )
      SELECT DISTINCT history."applicationId", am."personId"
      FROM history
      JOIN public."ApplicationMember" am ON am."applicationId" = history."applicationId"
      JOIN public."Person" p ON p.id = am."personId" AND p."organizationId" = v_contract."organizationId"
      WHERE am.role IN ('MAIN_APPLICANT','CO_APPLICANT')
    LOOP
      INSERT INTO public."Notification" ("organizationId", "personId", "eventType", title, body)
      VALUES (v_contract."organizationId", v_recipient."personId", 'application_closed',
        'Ansökan är avslutad', 'Objektet har hyrts ut och din ansökan är avslutad.');
    END LOOP;
  END IF;
  IF public.rental_period_is_current(v_contract."startDate", v_contract."endDate", NULL) THEN
    UPDATE public."Unit" SET "status" = 'RENTED' WHERE "id" = v_contract."unitId";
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
