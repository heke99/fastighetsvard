BEGIN;

-- confirm_move_in_plan already holds this contract lock before changing the appointment.
CREATE FUNCTION public.guard_move_in_end_date()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public."MoveInCase" WHERE "contractId"=NEW.id
    AND "organizationId"=NEW."organizationId" AND status IN ('PENDING','IN_PROGRESS')
    AND ("scheduledAt" AT TIME ZONE 'Europe/Stockholm')::date > NEW."endDate"::date) THEN
    RAISE EXCEPTION 'move_in_after_end' USING ERRCODE='22023';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_move_in_end_date() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_move_in_end_date() TO service_role;
CREATE TRIGGER guard_move_in_end_date BEFORE UPDATE OF "endDate" ON public."Contract"
  FOR EACH ROW WHEN (NEW."endDate" IS NOT NULL AND (OLD."endDate" IS NULL OR NEW."endDate"<OLD."endDate"))
  EXECUTE FUNCTION public.guard_move_in_end_date();

CREATE OR REPLACE FUNCTION public.complete_move_in(p_move_in_id text,
  p_checklist jsonb,
  p_expected_contract_version integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_case public."MoveInCase"%ROWTYPE;
  v_contract public."Contract"%ROWTYPE;
  v_actor text := public.current_app_user_id();
  v_today date := (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date;
  v_reason text;
  v_decision jsonb;
  v_actual date := v_today;
  v_checklist jsonb;
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.app_has_permission('contracts:update') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_case FROM public."MoveInCase" WHERE "id" = p_move_in_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'move_in_not_found' USING ERRCODE = 'P0002'; END IF;
  IF auth.role() <> 'service_role' AND public.current_app_organization_id() IS DISTINCT FROM v_case."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_contract FROM public."Contract" WHERE "id" = v_case."contractId" FOR UPDATE;
  SELECT * INTO STRICT v_case FROM public."MoveInCase" WHERE "id" = p_move_in_id FOR UPDATE;
  IF v_case."status" = 'COMPLETED' THEN
    RETURN jsonb_build_object('moveInId', p_move_in_id, 'status', 'COMPLETED');
  END IF;
  IF v_case."status" NOT IN ('PENDING','IN_PROGRESS') THEN
    RAISE EXCEPTION 'move_in_case_not_open';
  END IF;
  IF v_contract."version" IS DISTINCT FROM p_expected_contract_version THEN RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = 'PT409'; END IF;
  IF v_contract."status" <> 'ACTIVE' THEN RAISE EXCEPTION 'contract_not_active' USING ERRCODE = 'P0001'; END IF;
  IF p_checklist ? 'actualMoveInDate' THEN
    IF coalesce(p_checklist->>'actualMoveInDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
      RAISE EXCEPTION 'invalid_move_in_registration' USING ERRCODE='22023';
    END IF;
    v_actual := (p_checklist->>'actualMoveInDate')::date;
    IF v_actor IS NULL OR v_actual >= v_today OR v_actual < v_contract."startDate"::date
      OR jsonb_typeof(p_checklist->'registrationReason') IS DISTINCT FROM 'string'
      OR coalesce(length(btrim(p_checklist->>'registrationReason')),0) NOT BETWEEN 5 AND 500 THEN
      RAISE EXCEPTION 'invalid_move_in_registration' USING ERRCODE='22023';
    END IF;
  ELSIF p_checklist ? 'registrationReason' THEN
    RAISE EXCEPTION 'invalid_move_in_registration' USING ERRCODE='22023';
  END IF;
  IF v_actual > LEAST(v_contract."endDate"::date,
    (SELECT min("effectiveEndDate"::date) FROM public."Termination" WHERE "contractId"=v_contract.id
      AND status IN ('CONFIRMED','INSPECTION_BOOKED','COMPLETED'))) THEN
    RAISE EXCEPTION 'move_in_after_end' USING ERRCODE='22023';
  END IF;
  IF NOT (
    COALESCE((p_checklist->>'identityVerified')::boolean, false)
    AND COALESCE((p_checklist->>'inspectionCompleted')::boolean, false)
    AND COALESCE((p_checklist->>'keyReceiptCompleted')::boolean, false)
    AND COALESCE((p_checklist->>'tenantInformationAccepted')::boolean, false)
  ) THEN
    RAISE EXCEPTION 'move_in_checklist_incomplete' USING ERRCODE = 'P0001';
  END IF;
  v_checklist := p_checklist - 'earlyMoveInReason' - 'earlyMoveIn';
  IF v_contract."startDate"::date > v_today THEN
    v_reason := btrim(p_checklist->>'earlyMoveInReason');
    IF v_actor IS NULL OR jsonb_typeof(p_checklist->'earlyMoveInReason') IS DISTINCT FROM 'string'
       OR COALESCE(length(v_reason), 0) NOT BETWEEN 5 AND 500 THEN
      RAISE EXCEPTION 'documented_early_move_in_required' USING ERRCODE = '22023';
    END IF;
    v_decision := jsonb_build_object('reason', v_reason, 'decidedByUserId', v_actor,
      'decidedAt', CURRENT_TIMESTAMP, 'contractStartDate', v_contract."startDate"::date);
    v_checklist := v_checklist || jsonb_build_object('earlyMoveIn', v_decision);
  END IF;
  UPDATE public."MoveInCase" SET "status" = 'COMPLETED', "checklist" = v_checklist,
    "completedAt" = CURRENT_TIMESTAMP, "completedByUserId" = public.current_app_user_id() WHERE "id" = p_move_in_id;
  PERFORM public.write_audit_event(v_case."organizationId", 'move_in_completed', 'move_in', p_move_in_id,
    NULL, jsonb_strip_nulls(jsonb_build_object('contractId', v_case."contractId", 'earlyMoveIn', v_decision,
      'actualMoveInDate',v_actual,'registeredAt',CURRENT_TIMESTAMP)));
  RETURN jsonb_build_object('moveInId', p_move_in_id, 'status', 'COMPLETED');
END;
$$;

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
  -- Only new places are checked. Existing receipts and cancellation remain available.
  IF EXISTS (
    SELECT 1 FROM public."Viewing" other
    JOIN public."ViewingAttendee" joined ON joined."viewingId"=other.id
    WHERE other."listingId"=v_viewing."listingId" AND other.id<>p_viewing_id AND other."cancelledAt" IS NULL
      AND other."startsAt"<v_viewing."endsAt" AND other."endsAt">v_viewing."startsAt"
      AND joined."personId"=p_person_id AND joined.status IN ('BOOKED','WAITLISTED','CHECKED_IN')
  ) THEN RAISE EXCEPTION 'viewing_attendee_overlap' USING ERRCODE='PT409'; END IF;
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

CREATE OR REPLACE FUNCTION public.current_person_application_detail(p_application_id text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT jsonb_build_object(
    'id', a."id",
    'status', a."status",
    'title', COALESCE(s."snapshot" #>> '{listing,title}', l."title"),
    'submittedAt', a."submittedAt",
    'address', u."address",
    'city', u."city",
    'isMainApplicant', mine."role" = 'MAIN_APPLICANT',
    'coApplicantCount', (SELECT count(*) FROM public."ApplicationMember" m WHERE m."applicationId"=a.id AND m.role='CO_APPLICANT'),
    'canWithdraw', mine."role" = 'MAIN_APPLICANT' AND a."status" NOT IN ('CLOSED','WITHDRAWN','ACCEPTED','CONTRACT_SENT','CONTRACT_SIGNED')
      AND NOT EXISTS (
        SELECT 1 FROM public."Offer" o
        WHERE o."applicationId" = a."id" AND o."status" = 'SENT' AND o."expiresAt" > CURRENT_TIMESTAMP
      ),
    'supplementRequest', pending.comment,
    'supplementRequestId', pending.id,
    'supplementHistory', CASE WHEN mine.role='MAIN_APPLICANT' THEN (
      SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'question',q.comment,'answer',r.comment,
        'requestedAt',q."createdAt",'answeredAt',r."createdAt") ORDER BY r."createdAt" DESC,r.id), '[]'::jsonb)
      FROM public."ApplicationStatusEvent" r
      -- Historical replies have no explicit link. Only pair an immediately preceding,
      -- unambiguous request. Never associate by arbitrary ordering of tied timestamps.
      LEFT JOIN LATERAL (
        SELECT e.id FROM public."ApplicationStatusEvent" e
        WHERE r."answeredRequestId" IS NULL AND e."applicationId"=a.id
          AND e."toStatus"='NEEDS_SUPPLEMENT' AND e."createdAt"<r."createdAt"
          AND NOT EXISTS (SELECT 1 FROM public."ApplicationStatusEvent" other
            WHERE other."applicationId"=a.id AND other.id NOT IN (r.id,e.id)
              AND other."createdAt" BETWEEN e."createdAt" AND r."createdAt")
          AND NOT EXISTS (SELECT 1 FROM public."ApplicationStatusEvent" response WHERE response."answeredRequestId"=e.id)
      ) legacy ON true
      LEFT JOIN public."ApplicationStatusEvent" q ON q.id=coalesce(r."answeredRequestId",legacy.id)
        AND q."applicationId"=a.id AND q."toStatus"='NEEDS_SUPPLEMENT'
      WHERE r."applicationId"=a.id AND r."fromStatus"='NEEDS_SUPPLEMENT' AND r."toStatus"='UNDER_REVIEW'
        AND r."changedByUserId" IS NULL
    ) END,
    'withdrawalReason', CASE WHEN mine."role" = 'MAIN_APPLICANT' THEN (
      SELECT CASE WHEN o.status = 'WITHDRAWN' THEN o."withdrawalReason" END
      FROM public."Offer" o WHERE o."applicationId" = a.id
        AND o."organizationId" = a."organizationId" AND o."personId" = mine."personId"
      ORDER BY o.version DESC, o.id LIMIT 1
    ) END,
    'answers', CASE WHEN mine."role" = 'MAIN_APPLICANT'
      THEN s."snapshot" -> 'submittedPayload'
      ELSE NULL END
  )
  FROM public."Application" a
  JOIN public."ApplicationMember" mine
    ON mine."applicationId" = a."id" AND mine."personId" = public.current_app_person_id()
  JOIN public."Listing" l ON l."id" = a."listingId"
  JOIN public."Unit" u ON u."id" = l."unitId"
  LEFT JOIN public."ApplicationSnapshot" s ON s."applicationId" = a."id"
  LEFT JOIN LATERAL (
    SELECT e.id,e.comment FROM public."ApplicationStatusEvent" e
    WHERE e."applicationId"=a.id AND e."toStatus"='NEEDS_SUPPLEMENT'
      AND a.status='NEEDS_SUPPLEMENT' AND mine.role='MAIN_APPLICANT'
      AND NOT EXISTS (SELECT 1 FROM public."ApplicationStatusEvent" r WHERE r."answeredRequestId"=e.id)
    ORDER BY e."createdAt" DESC,e.id DESC LIMIT 1
  ) pending ON true
  WHERE a."id" = p_application_id AND a."organizationId" = public.current_app_organization_id()
  ORDER BY CASE WHEN mine."role" = 'MAIN_APPLICANT' THEN 0 ELSE 1 END
  LIMIT 1
$function$;

COMMIT;
