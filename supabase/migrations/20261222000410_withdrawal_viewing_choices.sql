BEGIN;

-- Only callers enforcing main applicant ownership may project these choices.
CREATE FUNCTION public.application_withdrawal_viewings(p_application_id text,p_person_id text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',b.id,'status',b.status,'startsAt',v."startsAt",
    'version',v."scheduleVersion") ORDER BY v."startsAt",v.id),'[]'::jsonb)
  FROM public."ViewingAttendee" b
  JOIN public."Viewing" v ON v.id=b."viewingId"
  JOIN public."Application" a ON a.id=b."applicationId" AND a."listingId"=v."listingId"
    AND a."organizationId"=v."organizationId"
  WHERE b."applicationId"=p_application_id AND b."personId"=p_person_id
    AND b.status IN ('BOOKED','WAITLISTED') AND v."cancelledAt" IS NULL AND v."startsAt">CURRENT_TIMESTAMP
$$;
REVOKE ALL ON FUNCTION public.application_withdrawal_viewings(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.application_withdrawal_viewings(text,text) TO service_role;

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
    'withdrawalViewings', CASE WHEN mine.role='MAIN_APPLICANT'
      THEN public.application_withdrawal_viewings(a.id,mine."personId") END,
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

CREATE OR REPLACE FUNCTION public.withdraw_rental_application(
  p_application_id text,
  p_person_id text,
  p_reason text,
  p_viewings jsonb,
  p_operation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions, pg_temp
AS $$
DECLARE
  v_app public."Application"%ROWTYPE;
  v_claim record;
  v_decision jsonb;
  v_submitted jsonb;
  v_current jsonb;
  v_cancelled integer := 0;
  v_receipt jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' AND public.current_app_person_id() IS DISTINCT FROM p_person_id THEN
    RAISE EXCEPTION 'person_mismatch' USING ERRCODE = '42501';
  END IF;
  SELECT a.* INTO v_app
  FROM public."Application" a
  WHERE a."id" = p_application_id
    AND EXISTS (
      SELECT 1 FROM public."ApplicationMember" am
      WHERE am."applicationId" = a."id" AND am."personId" = p_person_id AND am."role" = 'MAIN_APPLICANT'
    );
  IF NOT FOUND THEN RAISE EXCEPTION 'application_not_found' USING ERRCODE = 'P0002'; END IF;
  IF auth.role() IS DISTINCT FROM 'service_role' AND public.current_app_organization_id() IS DISTINCT FROM v_app."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_viewings) IS DISTINCT FROM 'array' OR p_operation_id IS NULL THEN
    RAISE EXCEPTION 'withdrawal_viewings_changed' USING ERRCODE='PT409';
  END IF;
  SELECT * INTO v_claim FROM public.claim_idempotent_operation(v_app."organizationId",'person',p_person_id,
    'application_withdrawal',p_operation_id::text,
    encode(extensions.digest(convert_to(jsonb_build_array(p_application_id,p_reason,p_viewings)::text,'UTF8'),'sha256'),'hex'),120);
  IF v_claim."isReplay" THEN RETURN v_claim."responseBody"; END IF;

  -- Booking, cancellation and publication lock Viewing before the listing advisory lock.
  -- Serialize the reviewed set before taking the application lock used by their triggers.
  PERFORM 1 FROM public."Viewing" WHERE "listingId"=v_app."listingId" AND "cancelledAt" IS NULL
    AND "startsAt">CURRENT_TIMESTAMP ORDER BY id FOR UPDATE;
  PERFORM pg_advisory_xact_lock(hashtextextended('viewing:' || v_app."listingId", 0));
  SELECT a.* INTO v_app FROM public."Application" a
  JOIN public."ApplicationMember" m ON m."applicationId"=a.id AND m.role='MAIN_APPLICANT' AND m."personId"=p_person_id
  WHERE a.id=p_application_id AND a."listingId"=v_app."listingId" AND a."organizationId"=v_app."organizationId"
  FOR UPDATE OF a,m;
  IF NOT FOUND THEN RAISE EXCEPTION 'application_not_found' USING ERRCODE='P0002'; END IF;
  IF v_app."status" IN ('CLOSED','WITHDRAWN','ACCEPTED','CONTRACT_SENT','CONTRACT_SIGNED') THEN
    RAISE EXCEPTION 'application_cannot_be_withdrawn' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public."Offer" o
    WHERE o."applicationId" = p_application_id
      AND o."status" = 'SENT' AND o."expiresAt" > CURRENT_TIMESTAMP
  ) THEN
    RAISE EXCEPTION 'application_has_active_offer' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT FROM jsonb_array_elements(p_viewings) item WHERE jsonb_typeof(item)<>'object'
    OR coalesce(item->>'choice','') NOT IN ('keep','cancel')) THEN
    RAISE EXCEPTION 'withdrawal_viewings_changed' USING ERRCODE='PT409';
  END IF;
  SELECT coalesce(jsonb_agg(item-'choice' ORDER BY ord),'[]'::jsonb) INTO v_submitted
    FROM jsonb_array_elements(p_viewings) WITH ORDINALITY AS decisions(item,ord);
  SELECT coalesce(jsonb_agg(item-'startsAt' ORDER BY ord),'[]'::jsonb) INTO v_current
    FROM jsonb_array_elements(public.application_withdrawal_viewings(p_application_id,p_person_id))
      WITH ORDINALITY AS bookings(item,ord);
  IF v_submitted IS DISTINCT FROM v_current THEN
    RAISE EXCEPTION 'withdrawal_viewings_changed' USING ERRCODE='PT409';
  END IF;

  UPDATE public."Application"
  SET "status" = 'WITHDRAWN', "closedAt" = CURRENT_TIMESTAMP, "version" = "version" + 1
  WHERE "id" = p_application_id;
  INSERT INTO public."ApplicationStatusEvent" ("applicationId", "fromStatus", "toStatus", "comment")
  VALUES (p_application_id, v_app."status", 'WITHDRAWN', p_reason);
  FOR v_decision IN SELECT value FROM jsonb_array_elements(p_viewings) LOOP
    IF v_decision->>'choice'='cancel' THEN
      PERFORM public.cancel_viewing_booking(v_decision->>'id',p_person_id);
      v_cancelled := v_cancelled+1;
    ELSE
      -- A kept booking becomes independent. The audit preserves its origin and choice.
      UPDATE public."ViewingAttendee" SET "applicationId"=NULL
        WHERE id=v_decision->>'id' AND "personId"=p_person_id AND "applicationId"=p_application_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'withdrawal_viewings_changed' USING ERRCODE='PT409'; END IF;
    END IF;
  END LOOP;
  PERFORM public.write_audit_event(v_app."organizationId", 'application_withdrawn', 'application', p_application_id,
    jsonb_build_object('status', v_app."status"), jsonb_build_object('status','WITHDRAWN','viewings',p_viewings), 'person', p_person_id);
  v_receipt := jsonb_build_object('applicationId',p_application_id,'status','WITHDRAWN',
    'kept',jsonb_array_length(p_viewings)-v_cancelled,'cancelled',v_cancelled,'operationId',p_operation_id);
  PERFORM public.complete_idempotent_operation(v_claim."recordId",200,v_receipt);
  RETURN v_receipt;
END;
$$;

REVOKE ALL ON FUNCTION public.withdraw_rental_application(text,text,text,jsonb,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.withdraw_rental_application(text,text,text,jsonb,uuid) TO authenticated, service_role;

-- Preserve old callers only when there is no linked booking to decide on.
CREATE OR REPLACE FUNCTION public.withdraw_rental_application(p_application_id text,p_person_id text,p_reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.withdraw_rental_application(p_application_id,p_person_id,p_reason,'[]'::jsonb,gen_random_uuid())
$$;

COMMIT;
