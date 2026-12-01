BEGIN;

CREATE FUNCTION public.queue_guest_maintenance_reply(p_request_id text, p_body text, p_operation_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp
AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_actor text := public.current_app_user_id();
  v_request public."MaintenanceRequest"%ROWTYPE;
  v_guest public."PublicIntake"%ROWTYPE;
  v_claim record;
  v_comment_id text;
  v_response jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR v_actor IS NULL OR v_org IS NULL
    OR NOT public.app_has_permission('maintenance:update') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  IF length(p_request_id) NOT BETWEEN 1 AND 128 OR p_request_id IS NULL OR p_operation_id IS NULL
    OR nullif(btrim(p_body), '') IS NULL OR length(p_body) > 4000 THEN
    RAISE EXCEPTION 'invalid_guest_reply' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_request FROM public."MaintenanceRequest"
    WHERE id = p_request_id AND "organizationId" = v_org AND "personId" IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'guest_case_not_found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_guest FROM public."PublicIntake"
    WHERE "maintenanceRequestId" = p_request_id AND "organizationId" = v_org AND kind = 'maintenance' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'guest_case_not_found' USING ERRCODE = 'P0002'; END IF;

  SELECT * INTO v_claim FROM public.claim_idempotent_operation(
    v_org, 'user', v_actor, 'guest_maintenance_reply', p_operation_id::text,
    encode(digest(convert_to(jsonb_build_array(p_request_id, btrim(p_body))::text, 'UTF8'), 'sha256'), 'hex'), 120);
  IF v_claim."isReplay" THEN RETURN v_claim."responseBody"; END IF;
  IF v_request.status IN ('CLOSED', 'REJECTED') OR nullif(btrim(v_guest.email), '') IS NULL THEN
    RAISE EXCEPTION 'guest_reply_unavailable' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public."MaintenanceComment" ("requestId", "authorUserId", "authorName", body, "isInternal")
    VALUES (p_request_id, v_actor, 'Förvaltningen', btrim(p_body), false) RETURNING id INTO v_comment_id;
  PERFORM public.enqueue_outbox_event(v_org, 'maintenance.mail.guest_reply', 'maintenance_comment', v_comment_id,
    btrim(v_guest.email), '{}'::jsonb, 'maintenance/mail/guest-reply/' || v_comment_id);
  PERFORM public.write_audit_event(v_org, 'guest_maintenance_reply_queued', 'maintenance_request', p_request_id,
    NULL, jsonb_build_object('commentId', v_comment_id), 'user', v_actor);

  v_response := jsonb_build_object('id', v_comment_id, 'queued', true);
  PERFORM public.complete_idempotent_operation(v_claim."recordId", 201, v_response);
  RETURN v_response;
END
$function$;
REVOKE ALL ON FUNCTION public.queue_guest_maintenance_reply(text,text,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.queue_guest_maintenance_reply(text,text,uuid) TO authenticated;

CREATE INDEX "OutboxEvent_guest_maintenance_reply_due_idx"
  ON public."OutboxEvent" ("nextAttemptAt", "createdAt", id)
  WHERE "eventType" = 'maintenance.mail.guest_reply' AND status IN ('PENDING', 'PROCESSING', 'FAILED');

CREATE OR REPLACE FUNCTION public.claim_maintenance_mail(p_worker_id text, p_limit integer DEFAULT 10)
RETURNS SETOF public."OutboxEvent"
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  PERFORM public.assert_service_role();
  RETURN QUERY
  WITH picked AS (
    SELECT "id" FROM public."OutboxEvent"
    WHERE "eventType" IN ('maintenance.mail.internal', 'maintenance.mail.receipt', 'maintenance.mail.guest_reply', 'interest.mail.internal', 'interest.mail.receipt')
      AND (("status" IN ('PENDING', 'FAILED') AND "nextAttemptAt" <= CURRENT_TIMESTAMP)
        OR ("status" = 'PROCESSING' AND "leaseExpiresAt" <= CURRENT_TIMESTAMP))
    ORDER BY "nextAttemptAt", "createdAt", "id"
    FOR UPDATE SKIP LOCKED
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 10), 10))
  )
  UPDATE public."OutboxEvent" o
  SET "status" = 'PROCESSING',
      "claimedAt" = CURRENT_TIMESTAMP,
      "claimedBy" = p_worker_id,
      "leaseExpiresAt" = CURRENT_TIMESTAMP + interval '2 minutes',
      "attemptCount" = o."attemptCount" + 1
  FROM picked WHERE o."id" = picked."id"
  RETURNING o.*;
END
$function$;

COMMIT;
