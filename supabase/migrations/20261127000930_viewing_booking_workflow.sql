BEGIN;

CREATE OR REPLACE FUNCTION public.create_viewing_booking(
  p_viewing_id text, p_person_id text, p_application_id text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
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

  PERFORM pg_advisory_xact_lock(hashtextextended('viewing:' || v_viewing."listingId", 0));
  SELECT * INTO v_booking FROM public."ViewingAttendee"
  WHERE "viewingId" = p_viewing_id AND "personId" = p_person_id;
  IF FOUND AND v_booking.status NOT IN ('CANCELLED','INVITED') THEN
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

  SELECT count(*) INTO v_count FROM public."ViewingAttendee"
  WHERE "viewingId" = p_viewing_id AND status IN ('BOOKED','CHECKED_IN','ATTENDED');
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
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_booking public."ViewingAttendee"%ROWTYPE;
  v_viewing public."Viewing"%ROWTYPE;
  v_promoted_id text;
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
  IF v_booking.status = 'BOOKED' THEN
    SELECT id INTO v_promoted_id FROM public."ViewingAttendee"
    WHERE "viewingId" = v_viewing.id AND status = 'WAITLISTED'
    ORDER BY "createdAt", id FOR UPDATE LIMIT 1;
    IF v_promoted_id IS NOT NULL THEN
      UPDATE public."ViewingAttendee" SET status = 'BOOKED' WHERE id = v_promoted_id;
      INSERT INTO public."Notification" ("organizationId","personId","eventType",title,body)
      SELECT v_viewing."organizationId", "personId", 'viewing_waitlist_promoted',
        'Du har fått en plats på visningen', 'Öppna Mina visningar för att se bokningen.'
      FROM public."ViewingAttendee" WHERE id = v_promoted_id;
    END IF;
  END IF;
  PERFORM public.write_audit_event(v_viewing."organizationId", 'viewing_booking_cancelled', 'viewing_attendee', p_booking_id,
    jsonb_build_object('status', v_booking.status), jsonb_build_object('status', 'CANCELLED'), 'person', p_person_id);
  RETURN jsonb_build_object('bookingId', p_booking_id, 'status', 'CANCELLED');
END
$function$;

CREATE FUNCTION public.sync_viewing_application_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_application public."Application"%ROWTYPE;
  v_status public."ApplicationStatus";
BEGIN
  IF NEW."applicationId" IS NULL OR NEW.status NOT IN ('BOOKED','CANCELLED') THEN RETURN NEW; END IF;
  SELECT * INTO v_application FROM public."Application" WHERE id = NEW."applicationId" FOR UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  IF NEW.status = 'BOOKED' AND v_application.status IN ('QUALIFIED','VIEWING_OFFERED') THEN
    v_status := 'VIEWING_BOOKED';
  ELSIF NEW.status = 'CANCELLED' AND v_application.status = 'VIEWING_BOOKED'
    AND NOT EXISTS (SELECT 1 FROM public."ViewingAttendee" WHERE "applicationId" = v_application.id
      AND status IN ('BOOKED','CHECKED_IN','ATTENDED'))
  THEN
    v_status := 'VIEWING_OFFERED';
  END IF;
  IF v_status IS NOT NULL THEN
    UPDATE public."Application" SET status = v_status, version = version + 1 WHERE id = v_application.id;
    INSERT INTO public."ApplicationStatusEvent" ("applicationId","fromStatus","toStatus",comment,"changedByUserId")
    VALUES (v_application.id, v_application.status, v_status, 'Visningsbokning uppdaterad', public.current_app_user_id());
    PERFORM public.write_audit_event(
      v_application."organizationId", 'application_status_changed', 'application', v_application.id,
      jsonb_build_object('status', v_application.status), jsonb_build_object('status', v_status),
      'person', NEW."personId"
    );
  END IF;
  RETURN NEW;
END
$function$;

CREATE TRIGGER "ViewingAttendee_sync_application_status"
AFTER INSERT OR UPDATE OF status ON public."ViewingAttendee"
FOR EACH ROW EXECUTE FUNCTION public.sync_viewing_application_status();

REVOKE ALL ON FUNCTION public.sync_viewing_application_status() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.current_person_viewing_bookings(p_listing_id text DEFAULT NULL, p_offset integer DEFAULT 0)
RETURNS TABLE (id text, "viewingId" text, "listingTitle" text, "startsAt" timestamp,
  location text, status public."ViewingAttendeeStatus")
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  SELECT a.id, v.id, l.title, v."startsAt", v.location, a.status
  FROM public."ViewingAttendee" a
  JOIN public."Viewing" v ON v.id = a."viewingId"
  JOIN public."Listing" l ON l.id = v."listingId"
  WHERE a."personId" = public.current_app_person_id()
    AND v."organizationId" = public.current_app_organization_id()
    AND v."startsAt" > CURRENT_TIMESTAMP AND a.status IN ('BOOKED','WAITLISTED')
    AND (p_listing_id IS NULL OR l.id = p_listing_id)
  ORDER BY v."startsAt", a.id
  OFFSET greatest(p_offset, 0) LIMIT 51;
$function$;

REVOKE ALL ON FUNCTION public.current_person_viewing_bookings(text,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_person_viewing_bookings(text,integer) TO authenticated;

COMMIT;
