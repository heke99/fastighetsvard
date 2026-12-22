BEGIN;

-- Correlate only with already acknowledged Resend submissions from this app.
CREATE UNIQUE INDEX "OutboxEvent_portal_resend_id" ON public."OutboxEvent" ((payload->>'providerId'))
  WHERE "eventType" IN ('portal.mail.notification','portal.mail.message','portal.mail.viewing')
    AND payload->>'providerId' IS NOT NULL;

CREATE FUNCTION public.record_portal_mail_event(p_provider_id uuid, p_event text, p_time timestamptz, p_event_id text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  precedence_order text[] := ARRAY['accepted','sent','delivery_delayed','delivered','failed','suppressed','bounced','complained'];
  job public."OutboxEvent"%ROWTYPE;
  history jsonb;
  next_status text;
BEGIN
  IF p_event IS NULL OR NOT p_event = ANY(precedence_order[2:]) OR p_time IS NULL
    OR p_event_id IS NULL OR length(p_event_id) NOT BETWEEN 1 AND 160 THEN
    RAISE EXCEPTION 'invalid_provider_event' USING ERRCODE='22023';
  END IF;
  SELECT * INTO job FROM public."OutboxEvent"
  WHERE "eventType" IN ('portal.mail.notification','portal.mail.message','portal.mail.viewing')
    AND status = 'COMPLETED' AND payload->>'deliveryOutcome'='sent'
    AND payload->>'providerId'=p_provider_id::text FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  history := coalesce(job.payload->'providerEvents','{}'::jsonb);
  -- One first occurrence per event type, even when the provider reorders or retries callbacks.
  IF history ? p_event AND (history->p_event->>'time')::timestamptz <= p_time THEN RETURN true; END IF;
  history := history || jsonb_build_object(p_event,jsonb_build_object('time',p_time,'id',p_event_id));
  next_status := precedence_order[greatest(array_position(precedence_order,job.payload->>'providerStatus'),
                                            array_position(precedence_order,p_event))];
  UPDATE public."OutboxEvent" SET payload = job.payload ||
    jsonb_build_object('providerEvents',history,'providerStatus',next_status)
    WHERE id=job.id AND "organizationId"=job."organizationId";
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.record_portal_mail_event(uuid,text,timestamptz,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_portal_mail_event(uuid,text,timestamptz,text) TO service_role;
COMMIT;
