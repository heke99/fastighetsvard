BEGIN;
SET LOCAL lock_timeout='5s';

-- Preserve the exact version behind each new portal offer. Do not infer the
-- identity of historical records from text, timing or the latest offer.
ALTER TABLE public."Notification" ADD COLUMN "offerId" text REFERENCES public."Offer"(id) ON DELETE SET NULL;
CREATE INDEX "Notification_offer_event" ON public."Notification" ("offerId","eventType") WHERE "offerId" IS NOT NULL;

CREATE OR REPLACE FUNCTION public.send_rental_offer(
  p_application_id text,
  p_expires_at timestamp,
  p_expected_application_version integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_application public."Application"%ROWTYPE;
  v_listing public."Listing"%ROWTYPE;
  v_unit public."Unit"%ROWTYPE;
  v_unit_id text;
  v_start timestamp;
  v_rent numeric(12,2);
  v_person_id text;
  v_offer_id text := gen_random_uuid()::text;
  v_offer_version integer;
BEGIN
  IF p_expires_at <= CURRENT_TIMESTAMP THEN
    RAISE EXCEPTION 'offer_expiry_must_be_future' USING ERRCODE = '22007';
  END IF;

  SELECT l."unitId" INTO v_unit_id
  FROM public."Application" a
  JOIN public."Listing" l ON l."id" = a."listingId" AND l."organizationId" = a."organizationId"
  WHERE a."id" = p_application_id
    AND (auth.role() = 'service_role' OR a."organizationId" = public.current_app_organization_id());
  IF NOT FOUND THEN RAISE EXCEPTION 'application_not_found' USING ERRCODE = 'P0002'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rental_offer_unit:' || v_unit_id, 0));

  SELECT * INTO v_application
  FROM public."Application"
  WHERE "id" = p_application_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'application_not_found' USING ERRCODE = 'P0002'; END IF;
  IF auth.role() <> 'service_role'
     AND public.current_app_organization_id() IS DISTINCT FROM v_application."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;
  IF auth.role() <> 'service_role' AND NOT public.app_has_property_permission('offers:create', (
    SELECT u."propertyId" FROM public."Listing" l
    JOIN public."Unit" u ON u."id" = l."unitId"
    WHERE l."id" = v_application."listingId" AND u."organizationId" = v_application."organizationId"
  )) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF p_expected_application_version IS NOT NULL
     AND v_application."version" <> p_expected_application_version THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = 'PT409';
  END IF;
  SELECT * INTO v_listing FROM public."Listing"
  WHERE "id" = v_application."listingId" FOR UPDATE;
  IF NOT FOUND OR v_listing."unitId" IS DISTINCT FROM v_unit_id THEN
    RAISE EXCEPTION 'listing_not_found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_unit FROM public."Unit"
  WHERE "id" = v_unit_id AND "organizationId" = v_application."organizationId" FOR UPDATE;
  IF NOT FOUND OR v_unit."status" IN ('SOLD','RENOVATING','BLOCKED','NOT_RENTABLE','ARCHIVED') THEN
    RAISE EXCEPTION 'unit_not_available' USING ERRCODE = '23P01';
  END IF;

  PERFORM public.expire_unsigned_rental_reservation(v_application."organizationId", v_unit_id);

  WITH expired AS (
    UPDATE public."Offer" o
    SET "status" = 'EXPIRED', "respondedAt" = CURRENT_TIMESTAMP, "version" = o."version" + 1
    FROM public."Listing" l
    WHERE l."id" = o."listingId" AND l."unitId" = v_unit_id
      AND o."organizationId" = v_application."organizationId" AND o."status" = 'SENT'
      AND (o."expiresAt" <= CURRENT_TIMESTAMP OR o."offeredStartDate" IS NULL)
    RETURNING o."applicationId"
  ), reopened AS (
    UPDATE public."Application" a
    SET "status" = 'UNDER_REVIEW', "version" = a."version" + 1
    WHERE a."id" IN (SELECT "applicationId" FROM expired) AND a."status" = 'OFFER_SENT'
    RETURNING a."id"
  )
  INSERT INTO public."ApplicationStatusEvent" ("applicationId", "fromStatus", "toStatus", "comment")
  SELECT "id", 'OFFER_SENT', 'UNDER_REVIEW', 'Erbjudandet gick ut eller hade inga sparade villkor' FROM reopened;

  SELECT * INTO STRICT v_application FROM public."Application" WHERE "id" = p_application_id;
  IF v_application."status" NOT IN ('QUALIFIED','UNDER_REVIEW','VIEWING_BOOKED','VIEWING_OFFERED') THEN
    RAISE EXCEPTION 'application_not_offerable' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public."Offer" o WHERE o."applicationId" = p_application_id AND o."status" = 'SENT'
  ) THEN RAISE EXCEPTION 'offer_already_open' USING ERRCODE = 'P0001'; END IF;
  IF v_listing."category" = 'SALE' THEN RAISE EXCEPTION 'unit_type_not_rentable' USING ERRCODE = '22023'; END IF;
  PERFORM public.contract_type_for_unit(v_unit."type");

  SELECT terms.rent, terms."startsAt" INTO v_rent, v_start
  FROM public.rental_offer_terms(v_application, v_listing, v_unit) terms;
  IF v_rent IS NULL OR v_rent <= 0 OR v_rent = 'NaN'::numeric THEN
    RAISE EXCEPTION 'listing_rent_required' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public."Reservation" r
    WHERE r."unitId" = v_listing."unitId" AND r."status" = 'ACTIVE'
  ) OR EXISTS (
    SELECT 1 FROM public."Contract" c
    WHERE c."unitId" = v_listing."unitId"
      AND c."status" IN ('SENT_FOR_SIGNING','PARTIALLY_SIGNED','SIGNED','ACTIVE')
      AND (LEAST(c."endDate"::date, c."confirmedTerminationEndsOn") IS NULL
        OR LEAST(c."endDate"::date, c."confirmedTerminationEndsOn") >= v_start::date)
  ) THEN
    RAISE EXCEPTION 'unit_not_available' USING ERRCODE = '23P01';
  END IF;

  SELECT am."personId" INTO v_person_id
  FROM public."ApplicationMember" am
  WHERE am."applicationId" = p_application_id AND am."role" = 'MAIN_APPLICANT'
  FOR UPDATE;
  IF v_person_id IS NULL THEN RAISE EXCEPTION 'main_applicant_missing' USING ERRCODE = 'P0002'; END IF;

  SELECT COALESCE(max(o."version"), 0) + 1 INTO v_offer_version
  FROM public."Offer" o WHERE o."applicationId" = p_application_id;

  INSERT INTO public."Offer" (
    "id", "organizationId", "listingId", "applicationId", "personId",
    "status", "expiresAt", "isInternalTransfer", "version",
    "offeredRent", "offeredStartDate", "offeredDeposit", "offeredNoticePeriodMonths"
  ) VALUES (
    v_offer_id, v_application."organizationId", v_application."listingId",
    p_application_id, v_person_id, 'SENT', p_expires_at,
    v_application."isInternalTransfer", v_offer_version,
    v_rent, v_start, v_unit."deposit", v_unit."noticePeriodMonths"
  );
  UPDATE public."Application"
  SET "status" = 'OFFER_SENT', "version" = "version" + 1
  WHERE "id" = p_application_id;
  INSERT INTO public."ApplicationStatusEvent" (
    "applicationId", "fromStatus", "toStatus", "comment", "changedByUserId"
  ) VALUES (
    p_application_id, v_application."status", 'OFFER_SENT',
    'Erbjudande skickat atomiskt', public.current_app_user_id()
  );
  UPDATE public."Unit" SET "status" = 'OFFER_SENT' WHERE "id" = v_listing."unitId";
  INSERT INTO public."Notification" (
    "organizationId", "personId", "eventType", "title", "body", "offerId", "relatedEntityType", "relatedEntityId"
  ) VALUES (
    v_application."organizationId", v_person_id, 'offer_sent',
    'Du har fått ett erbjudande',
    'Du har fått ett bostadserbjudande. Svara före ' || to_char(p_expires_at, 'YYYY-MM-DD HH24:MI') || '.',
    v_offer_id, 'application', p_application_id
  );
  PERFORM public.enqueue_outbox_event(
    v_application."organizationId", 'offer.sent', 'offer', v_offer_id,
    v_person_id,
    jsonb_build_object('offerId', v_offer_id, 'applicationId', p_application_id,
      'listingId', v_application."listingId", 'expiresAt', p_expires_at),
    'offer.sent:' || v_offer_id
  );
  PERFORM public.write_audit_event(
    v_application."organizationId", 'offer_sent', 'offer', v_offer_id,
    NULL, jsonb_build_object('applicationId', p_application_id, 'personId', v_person_id,
      'expiresAt', p_expires_at, 'version', v_offer_version),
    'user', public.current_app_user_id()
  );
  RETURN jsonb_build_object(
    'offerId', v_offer_id, 'applicationId', p_application_id, 'personId', v_person_id,
    'status', 'SENT', 'expiresAt', p_expires_at, 'version', v_offer_version
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.record_rental_offer_withdrawal()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  NEW."withdrawalReason" := CASE
    WHEN OLD.status = 'ACCEPTED' THEN 'Signeringen avslutades innan avtalet aktiverades.'
    WHEN EXISTS (
      SELECT 1 FROM public."Listing" l
      WHERE l.id = OLD."listingId" AND l."organizationId" = OLD."organizationId" AND l.status = 'COMPLETED'
    ) THEN 'Objektet har hyrts ut och erbjudandet gäller inte längre.'
    WHEN EXISTS (
      SELECT 1 FROM public."Listing" l
      JOIN public."Reservation" r ON r."unitId" = l."unitId" AND r."organizationId" = l."organizationId"
      WHERE l.id = OLD."listingId" AND l."organizationId" = OLD."organizationId"
        AND r.status = 'ACTIVE' AND r."offerId" IS DISTINCT FROM OLD.id
    ) THEN 'Ett annat erbjudande för objektet accepterades. Din ansökan är kvar för handläggning.'
    ELSE 'Uthyraren tog tillbaka erbjudandet. Kontakta oss om du vill veta mer.'
  END;
  INSERT INTO public."Notification" ("organizationId", "personId", "eventType", title, body,
    "offerId", "relatedEntityType", "relatedEntityId")
  SELECT OLD."organizationId", p.id, 'offer_withdrawn', 'Erbjudandet har återkallats', NEW."withdrawalReason",
    CASE WHEN OLD.status='SENT' AND OLD."expiresAt">CURRENT_TIMESTAMP THEN OLD.id END,
    'application', OLD."applicationId"
  FROM public."Person" p WHERE p.id = OLD."personId" AND p."organizationId" = OLD."organizationId";
  RETURN NEW;
END;
$function$;

-- Serialize the two orderings on the original outbox row. A late delivery
-- callback can arrive after a competing acceptance or after worker recovery.
CREATE FUNCTION public.handle_offer_mail_withdrawal()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  origin public."OutboxEvent"%ROWTYPE;
  notice public."Notification"%ROWTYPE;
  event_id text;
BEGIN
  IF TG_TABLE_NAME='Notification' THEN
    notice := NEW;
    SELECT j.* INTO origin FROM public."Notification" n
    JOIN public."OutboxEvent" j ON j."idempotencyKey"='portal/mail/notification/'||n.id
      AND j."aggregateId"=n.id AND j."organizationId"=n."organizationId"
    WHERE n."offerId"=notice."offerId" AND n."eventType"='offer_sent'
      AND n."organizationId"=notice."organizationId" AND n."personId"=notice."personId"
      AND n."relatedEntityId"=notice."relatedEntityId" FOR UPDATE OF j;
    IF NOT FOUND THEN RETURN NEW; END IF;
    IF origin.status IN ('PENDING','FAILED') THEN
      UPDATE public."OutboxEvent" SET status='COMPLETED',"completedAt"=CURRENT_TIMESTAMP,
        "lastError"='offer_withdrawn_before_delivery',
        payload=(payload-'frozenEmail') || '{"deliveryOutcome":"skipped"}'::jsonb
      WHERE id=origin.id;
      RETURN NEW;
    END IF;
  ELSE
    origin := NEW;
    SELECT w.* INTO notice FROM public."Notification" n
    JOIN public."Notification" w ON w."offerId"=n."offerId" AND w."eventType"='offer_withdrawn'
      AND w."organizationId"=n."organizationId" AND w."personId"=n."personId"
      AND w."relatedEntityId"=n."relatedEntityId"
    WHERE n.id=origin."aggregateId" AND n."organizationId"=origin."organizationId"
      AND n."eventType"='offer_sent';
    IF NOT FOUND THEN RETURN NEW; END IF;
  END IF;

  -- Provider acceptance alone is not delivery. No inference from another
  -- offer, the in-app receipt, or notification text on historical rows.
  IF origin.status='COMPLETED' AND origin."eventType"='portal.mail.notification'
    AND origin.payload->>'kind'='offer_sent' AND origin.payload->>'personId'=notice."personId"
    AND origin.payload->>'deliveryOutcome'='sent' AND origin.payload->>'providerStatus'='delivered'
    AND origin.payload->'providerEvents' ? 'delivered'
    AND origin.payload->>'offerMailbox' ~ '^[0-9a-f]{64}$' THEN
    event_id := public.enqueue_outbox_event(notice."organizationId",'portal.mail.notification',
      'notification',notice.id,NULL,jsonb_build_object('kind','offer_withdrawn','personId',notice."personId",
        'originalJobId',origin.id),'portal/mail/withdrawal/'||notice."offerId");
    UPDATE public."OutboxEvent" SET "webhookEligible"=false WHERE id=event_id;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.handle_offer_mail_withdrawal() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_offer_mail_withdrawal() TO service_role;
CREATE TRIGGER "Notification_offer_withdrawal_mail" AFTER INSERT ON public."Notification"
FOR EACH ROW WHEN (NEW."eventType"='offer_withdrawn' AND NEW."offerId" IS NOT NULL AND NEW.channel='IN_APP')
EXECUTE FUNCTION public.handle_offer_mail_withdrawal();

CREATE TRIGGER "Outbox_offer_delivery_receipt" AFTER UPDATE OF payload ON public."OutboxEvent"
FOR EACH ROW WHEN (NEW."eventType"='portal.mail.notification' AND NEW.payload->>'kind'='offer_sent'
  AND NEW.payload->>'providerStatus'='delivered' AND OLD.payload->>'providerStatus' IS DISTINCT FROM 'delivered')
EXECUTE FUNCTION public.handle_offer_mail_withdrawal();

COMMIT;
