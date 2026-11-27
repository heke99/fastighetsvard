BEGIN;

CREATE OR REPLACE FUNCTION public.change_application_status(
  p_application_id text,
  p_expected_status public."ApplicationStatus",
  p_to_status public."ApplicationStatus",
  p_comment text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $function$
DECLARE
  v_application public."Application"%ROWTYPE;
  v_allowed boolean := false;
  v_user_id text := public.current_app_user_id();
BEGIN
  SELECT * INTO v_application
  FROM public."Application"
  WHERE "id" = p_application_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'application_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF auth.role() <> 'service_role'
     AND public.current_app_organization_id() IS DISTINCT FROM v_application."organizationId" THEN
    RAISE EXCEPTION 'organization_mismatch' USING ERRCODE = '42501';
  END IF;
  IF auth.role() <> 'service_role' AND NOT public.app_has_property_permission('applications:update', (
    SELECT u."propertyId" FROM public."Listing" l
    JOIN public."Unit" u ON u."id" = l."unitId"
    WHERE l."id" = v_application."listingId" AND u."organizationId" = v_application."organizationId"
  )) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF v_application."status" IS DISTINCT FROM p_expected_status THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = '40001';
  END IF;

  -- Submission, applicant withdrawal, offers and contract states have
  -- dedicated commands and may not be forged by the review command.
  IF p_to_status IN (
    'SUBMITTED', 'OFFER_SENT', 'ACCEPTED', 'DECLINED',
    'CONTRACT_SENT', 'CONTRACT_SIGNED', 'WITHDRAWN', 'VIEWING_BOOKED'
  ) THEN
    RAISE EXCEPTION 'dedicated_application_command_required' USING ERRCODE = '55000';
  END IF;

  v_allowed := CASE v_application."status"
    WHEN 'SUBMITTED' THEN p_to_status = 'RECEIVED'
    WHEN 'RECEIVED' THEN p_to_status = 'UNDER_REVIEW'
    WHEN 'UNDER_REVIEW' THEN p_to_status IN ('NEEDS_SUPPLEMENT', 'QUALIFIED', 'NOT_QUALIFIED')
    WHEN 'NEEDS_SUPPLEMENT' THEN p_to_status = 'UNDER_REVIEW'
    WHEN 'QUALIFIED' THEN p_to_status IN ('VIEWING_OFFERED', 'CLOSED')
    WHEN 'NOT_QUALIFIED' THEN p_to_status IN ('CLOSED', 'UNDER_REVIEW')
    WHEN 'VIEWING_OFFERED' THEN p_to_status = 'CLOSED'
    WHEN 'VIEWING_BOOKED' THEN p_to_status IN ('QUALIFIED', 'CLOSED')
    WHEN 'ACCEPTED' THEN p_to_status = 'CLOSED'
    WHEN 'DECLINED' THEN p_to_status = 'CLOSED'
    WHEN 'CONTRACT_SIGNED' THEN p_to_status = 'CLOSED'
    ELSE false
  END;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'invalid_application_transition' USING ERRCODE = '22023';
  END IF;

  IF p_to_status = 'NEEDS_SUPPLEMENT' AND
     (NULLIF(btrim(p_comment), '') IS NULL OR char_length(p_comment) > 4000) THEN
    RAISE EXCEPTION 'supplement_request_required' USING ERRCODE = '22023';
  END IF;

  IF p_to_status = 'NEEDS_SUPPLEMENT' THEN
    INSERT INTO public."Notification" ("organizationId", "personId", "eventType", "title", "body")
    SELECT v_application."organizationId", am."personId", 'application_supplement_requested',
      'Din ansökan behöver kompletteras', 'Öppna din ansökan på Mina sidor för att läsa begäran.'
    FROM public."ApplicationMember" am
    WHERE am."applicationId" = p_application_id AND am."role" = 'MAIN_APPLICANT';
  END IF;

  UPDATE public."Application"
  SET
    "status" = p_to_status,
    "closedAt" = CASE WHEN p_to_status = 'CLOSED' THEN CURRENT_TIMESTAMP ELSE "closedAt" END,
    "version" = "version" + 1
  WHERE "id" = p_application_id;

  INSERT INTO public."ApplicationStatusEvent" (
    "applicationId", "fromStatus", "toStatus", "comment", "changedByUserId"
  ) VALUES (
    p_application_id, v_application."status", p_to_status, p_comment, v_user_id
  );

  PERFORM public.write_audit_event(
    v_application."organizationId",
    'application_status_changed',
    'application',
    p_application_id,
    jsonb_build_object('status', v_application."status", 'version', v_application."version"),
    jsonb_build_object('status', p_to_status, 'version', v_application."version" + 1)
  );
  PERFORM public.enqueue_outbox_event(
    v_application."organizationId",
    'application.status_changed',
    'application',
    p_application_id,
    NULL,
    jsonb_build_object(
      'applicationId', p_application_id,
      'fromStatus', v_application."status",
      'toStatus', p_to_status
    ),
    'application.status:' || p_application_id || ':' || (v_application."version" + 1)::text
  );

  RETURN jsonb_build_object(
    'applicationId', p_application_id,
    'fromStatus', v_application."status",
    'status', p_to_status,
    'version', v_application."version" + 1
  );
END
$function$;

COMMIT;
