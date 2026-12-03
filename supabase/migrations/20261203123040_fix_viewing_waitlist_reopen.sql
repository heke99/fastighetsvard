BEGIN;

-- Called by the canonical booking and cancellation commands after taking their
-- Viewing row and listing advisory locks and confirming public availability.
CREATE FUNCTION public.fill_viewing_waitlist(p_viewing_id text)
RETURNS integer
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_org text;
  v_capacity integer;
  v_booked integer;
  v_slots integer;
  v_promoted integer;
BEGIN
  SELECT "organizationId", "maxAttendees" INTO STRICT v_org, v_capacity
  FROM public."Viewing" WHERE id = p_viewing_id;
  SELECT count(*) INTO v_booked
  FROM public."ViewingAttendee"
  WHERE "viewingId" = p_viewing_id AND status IN ('BOOKED', 'CHECKED_IN', 'ATTENDED');
  v_slots := v_capacity - v_booked;
  IF v_slots <= 0 THEN RETURN v_booked; END IF;

  -- A NULL capacity uses LIMIT NULL, which reserves a place for every waiter.
  WITH next_attendees AS (
    SELECT id FROM public."ViewingAttendee"
    WHERE "viewingId" = p_viewing_id AND status = 'WAITLISTED'
    ORDER BY "createdAt", id LIMIT v_slots FOR UPDATE
  ), promoted AS (
    UPDATE public."ViewingAttendee" attendee SET status = 'BOOKED'
    FROM next_attendees next WHERE attendee.id = next.id
    RETURNING attendee."personId"
  )
  INSERT INTO public."Notification" ("organizationId", "personId", "eventType", title, body)
  SELECT v_org, "personId", 'viewing_waitlist_promoted',
    'Du har fått en plats på visningen', 'Öppna Mina visningar för att se bokningen.'
  FROM promoted;
  GET DIAGNOSTICS v_promoted = ROW_COUNT;
  RETURN v_booked + v_promoted;
END
$function$;
REVOKE ALL ON FUNCTION public.fill_viewing_waitlist(text) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.create_viewing_booking(p_viewing_id text, p_person_id text, p_application_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_viewing public."Viewing"%ROWTYPE;
  v_booking public."ViewingAttendee"%ROWTYPE;
  v_status public."ViewingAttendeeStatus";
  v_count integer;
  v_application_id text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role'
    AND public.current_app_person_id() IS DISTINCT FROM p_person_id
  THEN RAISE EXCEPTION 'person_mismatch' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_viewing FROM public."Viewing" WHERE id = p_viewing_id FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public."Person" WHERE id = p_person_id AND "organizationId" = v_viewing."organizationId"
  ) THEN RAISE EXCEPTION 'viewing_not_found'; END IF;

  IF v_viewing."cancelledAt" IS NOT NULL THEN RAISE EXCEPTION 'viewing_closed'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('viewing:' || v_viewing."listingId", 0));
  SELECT * INTO v_booking FROM public."ViewingAttendee"
  WHERE "viewingId" = p_viewing_id AND "personId" = p_person_id;
  IF FOUND AND v_booking.status NOT IN ('CANCELLED','INVITED') AND (v_viewing."startsAt" <= CURRENT_TIMESTAMP OR NOT EXISTS (SELECT 1 FROM public.published_listing_catalog WHERE id=v_viewing."listingId")) THEN
    IF p_application_id IS NOT NULL AND p_application_id IS DISTINCT FROM v_booking."applicationId" THEN RAISE EXCEPTION 'viewing_closed'; END IF;
    RETURN jsonb_build_object('bookingId', v_booking.id, 'status', v_booking.status);
  END IF;
  IF v_viewing."startsAt" <= CURRENT_TIMESTAMP
    OR NOT EXISTS (SELECT 1 FROM public.published_listing_catalog WHERE id = v_viewing."listingId")
  THEN RAISE EXCEPTION 'viewing_closed'; END IF;

  SELECT a.id INTO v_application_id
  FROM public."Application" a JOIN public."ApplicationMember" am ON am."applicationId" = a.id
  WHERE a."organizationId" = v_viewing."organizationId" AND a."listingId" = v_viewing."listingId"
    AND am."personId" = p_person_id AND am.role = 'MAIN_APPLICANT'
    AND a.status IN ('QUALIFIED','VIEWING_OFFERED','VIEWING_BOOKED')
    AND (p_application_id IS NULL OR a.id = p_application_id)
  ORDER BY a."createdAt" DESC, a.id LIMIT 1;
  IF p_application_id IS NOT NULL AND v_application_id IS NULL THEN
    RAISE EXCEPTION 'viewing_application_invalid' USING ERRCODE = '42501';
  END IF;

  IF v_booking.status NOT IN ('CANCELLED','INVITED') AND v_booking."applicationId" IS NOT NULL
    AND p_application_id IS NOT NULL AND v_booking."applicationId" <> p_application_id THEN
    RAISE EXCEPTION 'viewing_application_invalid' USING ERRCODE = '42501';
  END IF;

  -- A cancellation can leave a seat open while a listing is paused. Reserve
  -- reopened seats in queue order before deciding this caller's booking.
  v_count := public.fill_viewing_waitlist(p_viewing_id);
  IF v_booking.status = 'WAITLISTED' THEN
    SELECT * INTO STRICT v_booking FROM public."ViewingAttendee" WHERE id = v_booking.id;
  END IF;
  IF v_booking.id IS NOT NULL AND v_booking.status NOT IN ('CANCELLED','INVITED') THEN
    IF v_booking."applicationId" IS NULL AND v_application_id IS NOT NULL AND v_booking.status IN ('BOOKED','WAITLISTED') THEN
      UPDATE public."ViewingAttendee" SET "applicationId"=v_application_id, status=v_booking.status WHERE id=v_booking.id;
    END IF;
    RETURN jsonb_build_object('bookingId',v_booking.id,'status',v_booking.status);
  END IF;
  v_status := CASE WHEN v_viewing."maxAttendees" IS NOT NULL AND v_count >= v_viewing."maxAttendees"
    THEN 'WAITLISTED'::public."ViewingAttendeeStatus" ELSE 'BOOKED'::public."ViewingAttendeeStatus" END;
  INSERT INTO public."ViewingAttendee" ("viewingId", "personId", "applicationId", status)
  VALUES (p_viewing_id, p_person_id, v_application_id, v_status)
  ON CONFLICT ("viewingId", "personId") DO UPDATE
  SET id = CASE WHEN "ViewingAttendee".status = 'CANCELLED' THEN EXCLUDED.id ELSE "ViewingAttendee".id END,
      "applicationId" = EXCLUDED."applicationId", status = EXCLUDED.status, "createdAt" = CURRENT_TIMESTAMP
  RETURNING * INTO v_booking;
  PERFORM public.write_audit_event(v_viewing."organizationId", 'viewing_booked', 'viewing_attendee', v_booking.id,
    NULL, jsonb_build_object('viewingId', p_viewing_id, 'status', v_status), 'person', p_person_id);
  RETURN jsonb_build_object('bookingId', v_booking.id, 'status', v_status);
END
$function$;

CREATE OR REPLACE FUNCTION public.cancel_viewing_booking(p_booking_id text, p_person_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_booking public."ViewingAttendee"%ROWTYPE;
  v_viewing public."Viewing"%ROWTYPE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role'
    AND public.current_app_person_id() IS DISTINCT FROM p_person_id
  THEN RAISE EXCEPTION 'person_mismatch' USING ERRCODE = '42501'; END IF;
  SELECT v.* INTO v_viewing FROM public."Viewing" v JOIN public."ViewingAttendee" a ON a."viewingId" = v.id
  WHERE a.id = p_booking_id AND a."personId" = p_person_id
  FOR UPDATE OF v;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public."Person" WHERE id = p_person_id AND "organizationId" = v_viewing."organizationId"
  ) THEN RAISE EXCEPTION 'booking_not_found'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('viewing:' || v_viewing."listingId", 0));
  SELECT * INTO STRICT v_booking FROM public."ViewingAttendee"
  WHERE id = p_booking_id AND "personId" = p_person_id FOR UPDATE;
  IF v_booking.status = 'CANCELLED' THEN
    RETURN jsonb_build_object('bookingId', p_booking_id, 'status', 'CANCELLED');
  END IF;
  IF v_booking.status NOT IN ('BOOKED','WAITLISTED') OR v_viewing."startsAt" <= CURRENT_TIMESTAMP THEN
    RAISE EXCEPTION 'viewing_closed';
  END IF;
  UPDATE public."ViewingAttendee" SET status = 'CANCELLED' WHERE id = p_booking_id;
  IF v_booking.status = 'BOOKED' AND v_viewing."cancelledAt" IS NULL
    AND EXISTS (SELECT 1 FROM public.published_listing_catalog WHERE id = v_viewing."listingId") THEN
    PERFORM public.fill_viewing_waitlist(v_viewing.id);
  END IF;
  PERFORM public.write_audit_event(v_viewing."organizationId", 'viewing_booking_cancelled', 'viewing_attendee', p_booking_id,
    jsonb_build_object('status', v_booking.status), jsonb_build_object('status', 'CANCELLED'), 'person', p_person_id);
  RETURN jsonb_build_object('bookingId', p_booking_id, 'status', 'CANCELLED');
END
$function$;

COMMIT;
