BEGIN;

-- Forward-only email fan-out. Existing in-app records are not replayed and the
-- original webhook/in-app event status keeps its existing meaning. No message
-- body, subject, name, address or email address is copied to these queue rows.
CREATE FUNCTION public.queue_portal_notification_mail()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE v_event_id text;
BEGIN
  IF NEW.channel <> 'IN_APP' OR NEW."eventType" NOT IN (
    'application_received', 'application_supplement_requested', 'offer_sent',
    'contract_sent', 'maintenance_reply', 'viewing_waitlist_promoted'
  ) THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM public."Person" person WHERE person.id = NEW."personId"
    AND person."organizationId" = NEW."organizationId" AND person."gdprAnonymizedAt" IS NULL)
  THEN RETURN NEW; END IF;
  v_event_id := public.enqueue_outbox_event(NEW."organizationId", 'portal.mail.notification',
    'notification', NEW.id, NULL,
    jsonb_build_object('kind', NEW."eventType", 'personId', NEW."personId"),
    'portal/mail/notification/' || NEW.id);
  UPDATE public."OutboxEvent" SET "webhookEligible" = false WHERE id = v_event_id;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.queue_portal_notification_mail() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.queue_portal_notification_mail() TO service_role;
CREATE TRIGGER "Notification_queue_portal_mail" AFTER INSERT ON public."Notification"
FOR EACH ROW EXECUTE FUNCTION public.queue_portal_notification_mail();

CREATE FUNCTION public.queue_portal_message_mail()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE v_event_id text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public."Person" person WHERE person.id = NEW."recipientPersonId"
    AND person."organizationId" = NEW."organizationId" AND person."gdprAnonymizedAt" IS NULL
    AND (NEW."isImportant" OR person."optionalNotificationsEnabled"))
  THEN RETURN NEW; END IF;
  v_event_id := public.enqueue_outbox_event(NEW."organizationId", 'portal.mail.message',
    'message', NEW.id, NULL,
    jsonb_build_object('kind', 'message_received', 'personId', NEW."recipientPersonId"),
    'portal/mail/message/' || NEW.id);
  UPDATE public."OutboxEvent" SET "webhookEligible" = false WHERE id = v_event_id;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.queue_portal_message_mail() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.queue_portal_message_mail() TO service_role;
CREATE TRIGGER "Message_queue_portal_mail" AFTER INSERT ON public."Message"
FOR EACH ROW EXECUTE FUNCTION public.queue_portal_message_mail();

CREATE FUNCTION public.queue_viewing_transactional_mail()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE v_org text; v_kind text; v_event_id text;
BEGIN
  IF NEW.status NOT IN ('BOOKED', 'WAITLISTED', 'CANCELLED') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' AND NEW.status = 'CANCELLED' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NEW; END IF;
    -- The canonical waitlist-promotion Notification already queues that email.
    IF OLD.status = 'WAITLISTED' AND NEW.status = 'BOOKED' THEN RETURN NEW; END IF;
  END IF;
  SELECT viewing."organizationId" INTO v_org FROM public."Viewing" viewing
    JOIN public."Person" person ON person.id = NEW."personId"
      AND person."organizationId" = viewing."organizationId" AND person."gdprAnonymizedAt" IS NULL
    WHERE viewing.id = NEW."viewingId";
  IF v_org IS NULL THEN RETURN NEW; END IF;
  v_kind := CASE NEW.status WHEN 'BOOKED' THEN 'viewing_booked'
    WHEN 'WAITLISTED' THEN 'viewing_waitlisted' ELSE 'viewing_cancelled' END;
  v_event_id := public.enqueue_outbox_event(v_org, 'portal.mail.viewing',
    'viewing_attendee', NEW.id, NULL,
    jsonb_build_object('kind', v_kind, 'personId', NEW."personId", 'bookingStatus', NEW.status),
    -- A later real BOOKED -> CANCELLED -> BOOKED cycle is a new event even
    -- when an administrative command retains the same attendee ID. Unchanged
    -- updates exit above; command retries never create another transition.
    'portal/mail/viewing/' || NEW.id || '/' || NEW.status::text || '/' || gen_random_uuid()::text);
  UPDATE public."OutboxEvent" SET "webhookEligible" = false WHERE id = v_event_id;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.queue_viewing_transactional_mail() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.queue_viewing_transactional_mail() TO service_role;
CREATE TRIGGER "ViewingAttendee_queue_portal_mail"
AFTER INSERT OR UPDATE OF status ON public."ViewingAttendee"
FOR EACH ROW EXECUTE FUNCTION public.queue_viewing_transactional_mail();

CREATE INDEX "OutboxEvent_portal_mail_due_idx"
ON public."OutboxEvent" ("nextAttemptAt", "createdAt", id)
WHERE "eventType" IN ('portal.mail.notification', 'portal.mail.message', 'portal.mail.viewing')
  AND status IN ('PENDING', 'FAILED', 'PROCESSING');

CREATE FUNCTION public.claim_portal_mail(p_worker_id text, p_limit integer DEFAULT 10)
RETURNS SETOF public."OutboxEvent" LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  PERFORM public.assert_service_role();
  IF p_worker_id IS NULL OR length(btrim(p_worker_id)) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'invalid_mail_worker' USING ERRCODE='22023';
  END IF;
  RETURN QUERY WITH picked AS (
    SELECT id FROM public."OutboxEvent"
    WHERE "eventType" IN ('portal.mail.notification', 'portal.mail.message', 'portal.mail.viewing')
      AND ((status IN ('PENDING', 'FAILED') AND "nextAttemptAt" <= CURRENT_TIMESTAMP)
        OR (status = 'PROCESSING' AND "leaseExpiresAt" <= CURRENT_TIMESTAMP))
    ORDER BY "nextAttemptAt", "createdAt", id FOR UPDATE SKIP LOCKED
    LIMIT greatest(1, least(coalesce(p_limit, 10), 10))
  ) UPDATE public."OutboxEvent" job SET status = 'PROCESSING', "claimedAt" = CURRENT_TIMESTAMP,
    "claimedBy" = p_worker_id, "leaseExpiresAt" = CURRENT_TIMESTAMP + interval '2 minutes',
    "attemptCount" = job."attemptCount" + 1,
    payload = CASE WHEN job."attemptCount" = 0 THEN coalesce(job.payload, '{}'::jsonb)
      || jsonb_build_object('firstAttemptAt', CURRENT_TIMESTAMP) ELSE job.payload END
    FROM picked WHERE job.id = picked.id RETURNING job.*;
END;
$function$;
REVOKE ALL ON FUNCTION public.claim_portal_mail(text,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_portal_mail(text,integer) TO service_role;

COMMIT;
