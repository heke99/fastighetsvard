BEGIN;

ALTER TABLE public."ApplicationStatusEvent" ADD COLUMN "answeredRequestId" text;
CREATE UNIQUE INDEX "ApplicationStatusEvent_one_reply" ON public."ApplicationStatusEvent" ("answeredRequestId")
  WHERE "answeredRequestId" IS NOT NULL;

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
      LEFT JOIN public."ApplicationStatusEvent" q ON q.id=r."answeredRequestId"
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

CREATE OR REPLACE FUNCTION public.submit_application_supplement(p_application_id text, p_answer text, p_request_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_reply text;
  v_app public."Application"%ROWTYPE;
BEGIN
  IF NULLIF(btrim(p_answer), '') IS NULL OR char_length(p_answer) > 4000 THEN
    RAISE EXCEPTION 'supplement_answer_required' USING ERRCODE = '22023';
  END IF;
  SELECT a.* INTO v_app
  FROM public."Application" a
  WHERE a."id" = p_application_id
    AND a."organizationId" = public.current_app_organization_id()
    AND EXISTS (
      SELECT 1 FROM public."ApplicationMember" am
      WHERE am."applicationId" = a."id" AND am."role" = 'MAIN_APPLICANT'
        AND am."personId" = public.current_app_person_id()
    )
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'application_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'supplement_changed' USING ERRCODE='PT409'; END IF;
  IF v_app.status <> 'NEEDS_SUPPLEMENT' THEN
    SELECT id INTO v_reply FROM public."ApplicationStatusEvent" WHERE "applicationId"=p_application_id
      AND "answeredRequestId"=p_request_id AND comment=btrim(p_answer);
    IF FOUND THEN RETURN jsonb_build_object('requestId',p_request_id,'replyId',v_reply); END IF;
    RAISE EXCEPTION 'supplement_changed' USING ERRCODE='PT409';
  END IF;
  IF public.current_person_application_detail(p_application_id)->>'supplementRequestId' IS DISTINCT FROM p_request_id THEN
    RAISE EXCEPTION 'supplement_changed' USING ERRCODE='PT409';
  END IF;

  UPDATE public."Application" SET "status" = 'UNDER_REVIEW', "version" = "version" + 1
  WHERE "id" = p_application_id;
  INSERT INTO public."ApplicationStatusEvent" ("applicationId", "fromStatus", "toStatus", "comment", "answeredRequestId")
  VALUES (p_application_id, 'NEEDS_SUPPLEMENT', 'UNDER_REVIEW', btrim(p_answer),p_request_id) RETURNING id INTO v_reply;
  PERFORM public.write_audit_event(v_app."organizationId", 'application_supplement_submitted',
    'application', p_application_id, NULL, jsonb_build_object('status', 'UNDER_REVIEW'),
    'person', public.current_app_person_id());
  PERFORM public.enqueue_outbox_event(v_app."organizationId", 'application.status_changed', 'application',
    p_application_id, NULL, jsonb_build_object('applicationId', p_application_id,
    'fromStatus', 'NEEDS_SUPPLEMENT', 'toStatus', 'UNDER_REVIEW'),
    'application.status:' || p_application_id || ':' || (v_app."version" + 1)::text);
  RETURN jsonb_build_object('requestId',p_request_id,'replyId',v_reply);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.submit_application_supplement(text,text) FROM authenticated;
REVOKE ALL ON FUNCTION public.submit_application_supplement(text,text,text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.submit_application_supplement(text,text,text) TO authenticated;

COMMIT;
