BEGIN;

CREATE FUNCTION public.queue_maintenance_status_webhook(
  p_organization_id text, p_event_id text, p_event_type text, p_data jsonb
) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  INSERT INTO public."WebhookDelivery" ("organizationId","subscriptionId","eventId","eventType","payload","nextAttemptAt")
  SELECT p_organization_id, subscription.id, p_event_id, p_event_type,
    jsonb_build_object('id',p_event_id,'type',p_event_type,'createdAt',CURRENT_TIMESTAMP,'data',p_data),
    CURRENT_TIMESTAMP
  FROM public."WebhookSubscription" subscription
  WHERE subscription."organizationId"=p_organization_id AND subscription."isActive"
    AND subscription."retiredAt" IS NULL AND subscription.events @> ARRAY[p_event_type]
  ON CONFLICT ("subscriptionId","eventId") DO NOTHING
$$;
REVOKE ALL ON FUNCTION public.queue_maintenance_status_webhook(text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queue_maintenance_status_webhook(text,text,text,jsonb) TO service_role;

CREATE FUNCTION public.queue_maintenance_status_notifications()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  request public."MaintenanceRequest"%ROWTYPE;
  recipient text;
  mail_id text;
BEGIN
  IF current_setting('faddebo.transactional_maintenance_status',true) IS DISTINCT FROM 'on' THEN
    RETURN NEW;
  END IF;
  SELECT * INTO STRICT request FROM public."MaintenanceRequest" WHERE id=NEW."requestId";
  SELECT nullif(btrim(person.email),'') INTO recipient FROM public."Person" person
    WHERE person.id=request."personId" AND person."organizationId"=request."organizationId";
  IF recipient IS NULL THEN
    SELECT nullif(btrim(intake.email),'') INTO recipient FROM public."PublicIntake" intake
    WHERE intake."maintenanceRequestId"=request.id AND intake."organizationId"=request."organizationId"
      AND intake.kind='maintenance';
  END IF;
  IF recipient IS NOT NULL THEN
    mail_id := public.enqueue_outbox_event(request."organizationId",'maintenance.mail.status',
      'maintenance_request',request.id,recipient,jsonb_build_object('status',NEW."toStatus"),
      'maintenance/mail/status/' || NEW.id);
    UPDATE public."OutboxEvent" SET "webhookEligible"=false WHERE id=mail_id;
  END IF;
  PERFORM public.queue_maintenance_status_webhook(request."organizationId",
    'evt_maintenance_status_'||NEW.id,'maintenance_request.status_changed',
    jsonb_build_object('maintenanceRequestId',request.id,'status',NEW."toStatus"));
  IF NEW."toStatus"='DONE' THEN
    PERFORM public.queue_maintenance_status_webhook(request."organizationId",
      'evt_maintenance_done_'||NEW.id,'maintenance_request.completed',
      jsonb_build_object('maintenanceRequestId',request.id));
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.queue_maintenance_status_notifications() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queue_maintenance_status_notifications() TO service_role;
CREATE TRIGGER maintenance_status_notifications AFTER INSERT ON public."MaintenanceStatusEvent"
FOR EACH ROW EXECUTE FUNCTION public.queue_maintenance_status_notifications();

CREATE FUNCTION public.queue_work_order_status_webhook()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status OR
    (NEW.status='BOOKED' AND OLD."scheduledAt" IS DISTINCT FROM NEW."scheduledAt") THEN
    PERFORM public.queue_maintenance_status_webhook(NEW."organizationId",
      'evt_work_order_status_'||gen_random_uuid()::text,'work_order.status_changed',
      jsonb_build_object('workOrderId',NEW.id,'maintenanceRequestId',NEW."requestId",'status',NEW.status));
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.queue_work_order_status_webhook() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queue_work_order_status_webhook() TO service_role;
CREATE TRIGGER work_order_status_webhook AFTER UPDATE OF status,"scheduledAt" ON public."WorkOrder"
FOR EACH ROW EXECUTE FUNCTION public.queue_work_order_status_webhook();

CREATE FUNCTION public.change_maintenance_status(p_organization_id text, p_request_id text, p_expected_status public."MaintenanceStatus", p_to_status public."MaintenanceStatus", p_comment text, p_actor_user_id text, p_transactional_notifications boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM public.assert_service_role();
  PERFORM set_config('faddebo.transactional_maintenance_status',CASE WHEN p_transactional_notifications THEN 'on' ELSE 'off' END,true);
  RETURN public.change_maintenance_status(p_organization_id, p_request_id, p_expected_status, p_to_status, p_comment, p_actor_user_id);
END;
$$;
REVOKE ALL ON FUNCTION public.change_maintenance_status(text, text, public."MaintenanceStatus", public."MaintenanceStatus", text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_maintenance_status(text, text, public."MaintenanceStatus", public."MaintenanceStatus", text, text, boolean) TO service_role;

CREATE FUNCTION public.change_work_order_status(p_organization_id text, p_work_order_id text, p_expected_status public."WorkOrderStatus", p_to_status public."WorkOrderStatus", p_actor_user_id text, p_supplier_id text, p_time_reported numeric, p_materials_used text, p_cost numeric, p_notes text, p_scheduled_at timestamp, p_offered_supplier_id text, p_replace_report boolean, p_transactional_notifications boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM public.assert_service_role();
  PERFORM set_config('faddebo.transactional_maintenance_status',CASE WHEN p_transactional_notifications THEN 'on' ELSE 'off' END,true);
  IF NOT p_replace_report THEN
    RETURN public.change_work_order_status(p_organization_id, p_work_order_id, p_expected_status, p_to_status, p_actor_user_id, p_supplier_id, p_time_reported, p_materials_used, p_cost, p_notes, p_scheduled_at, p_offered_supplier_id);
  END IF;
  RETURN public.change_work_order_status(p_organization_id, p_work_order_id, p_expected_status, p_to_status, p_actor_user_id, p_supplier_id, p_time_reported, p_materials_used, p_cost, p_notes, p_scheduled_at, p_offered_supplier_id, p_replace_report);
END;
$$;
REVOKE ALL ON FUNCTION public.change_work_order_status(text, text, public."WorkOrderStatus", public."WorkOrderStatus", text, text, numeric, text, numeric, text, timestamp, text, boolean, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_work_order_status(text, text, public."WorkOrderStatus", public."WorkOrderStatus", text, text, numeric, text, numeric, text, timestamp, text, boolean, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.create_current_maintenance_work_order(
  p_request_id text, p_supplier_id text, p_title text, p_description text,
  p_priority public."MaintenancePriority", p_access_info text,
  p_scheduled_at timestamp without time zone, p_operation_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, extensions, pg_temp
AS $function$
DECLARE
  v_org text := public.current_app_organization_id();
  v_actor text := public.current_app_user_id();
  v_claim record;
  v_status public."MaintenanceStatus";
  v_order jsonb;
  v_comment text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR v_org IS NULL OR v_actor IS NULL
    OR NOT public.app_has_permission('workorders:create') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_claim FROM public.claim_idempotent_operation(
    v_org, 'user', v_actor, 'maintenance_work_order_create', p_operation_id::text,
    encode(digest(jsonb_build_array(p_request_id, p_supplier_id, p_title, p_description,
      p_priority, p_access_info, p_scheduled_at::timestamp(3))::text, 'sha256'), 'hex')
  );
  IF v_claim."isReplay" THEN RETURN v_claim."responseBody" || '{"replayed":true}'::jsonb; END IF;

  SELECT status INTO v_status FROM public."MaintenanceRequest"
    WHERE id=p_request_id AND "organizationId"=v_org FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'maintenance_request_not_found'; END IF;
  IF v_status IN ('CLOSED','REJECTED') THEN RAISE EXCEPTION 'maintenance_work_order_closed'; END IF;
  IF EXISTS (SELECT 1 FROM public."PublicIntake" WHERE "maintenanceRequestId"=p_request_id
    AND "organizationId"=v_org AND "needsLinking") THEN
    RAISE EXCEPTION 'maintenance_guest_location_required';
  END IF;
  IF EXISTS (SELECT 1 FROM public."WorkOrder" WHERE "requestId"=p_request_id AND "organizationId"=v_org
    AND status NOT IN ('CANCELLED','INVOICED')) THEN
    RAISE EXCEPTION 'maintenance_work_order_exists';
  END IF;

  v_order := public.create_work_order(v_org,p_request_id,p_supplier_id,NULL,
    p_title,p_description,p_priority,p_access_info,p_scheduled_at,v_actor);
  PERFORM set_config('faddebo.transactional_maintenance_status','on',true);
  v_comment := 'Arbetsorder #' || (v_order->>'orderNumber') || ' skapad';
  IF v_status = 'RECEIVED' THEN
    PERFORM public.change_maintenance_status(v_org,p_request_id,'RECEIVED','CONFIRMED',v_comment,v_actor);
    v_status := 'CONFIRMED';
  END IF;
  IF v_status IN ('CONFIRMED','ASSESSING') THEN
    PERFORM public.change_maintenance_status(v_org,p_request_id,v_status,'ASSIGNED',v_comment,v_actor);
    v_order := v_order || '{"maintenanceStatusChanged":true}'::jsonb;
  END IF;
  PERFORM public.complete_idempotent_operation(v_claim."recordId",201,v_order);
  RETURN v_order;
END;
$function$;
REVOKE ALL ON FUNCTION public.create_current_maintenance_work_order(text,text,text,text,public."MaintenancePriority",text,timestamp,uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_current_maintenance_work_order(text,text,text,text,public."MaintenancePriority",text,timestamp,uuid)
  TO authenticated;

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
    WHERE "eventType" IN ('maintenance.mail.internal', 'maintenance.mail.receipt', 'interest.mail.internal', 'interest.mail.receipt','maintenance.mail.status','maintenance.mail.guest_reply')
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
CREATE INDEX "OutboxEvent_maintenance_status_mail_due_idx"
ON public."OutboxEvent" ("nextAttemptAt","createdAt",id)
WHERE "eventType"='maintenance.mail.status' AND status IN ('PENDING','FAILED','PROCESSING');

CREATE OR REPLACE FUNCTION public.operational_queue_health()
RETURNS TABLE(queue text, pending bigint, retrying bigint, "terminalFailures" bigint, "oldestPendingAt" timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp SET timezone = 'UTC'
AS $$
  WITH queue_names(name) AS (VALUES
    ('webhook_outbox'), ('webhook_delivery'), ('accounting_inbound'),
    ('maintenance_mail'), ('portal_mail'), ('integration_sync')
  ), jobs(name, is_pending, is_retry, is_terminal, created_at) AS (
    SELECT CASE
      WHEN "eventType" IN ('application.submitted', 'contract.activated', 'listing.published') THEN 'webhook_outbox'
      WHEN "eventType" IN ('maintenance.mail.internal', 'maintenance.mail.receipt', 'maintenance.mail.status', 'maintenance.mail.guest_reply', 'interest.mail.internal', 'interest.mail.receipt') THEN 'maintenance_mail'
      ELSE 'portal_mail'
    END, status <> 'DEAD_LETTER', "attemptCount" > 1 OR status = 'FAILED',
      status = 'DEAD_LETTER', "createdAt" AT TIME ZONE 'UTC'
    FROM public."OutboxEvent"
    WHERE status IN ('PENDING', 'PROCESSING', 'FAILED', 'DEAD_LETTER')
      AND (("webhookEligible" AND "eventType" IN ('application.submitted', 'contract.activated', 'listing.published'))
        OR "eventType" IN ('maintenance.mail.internal', 'maintenance.mail.receipt', 'maintenance.mail.status', 'maintenance.mail.guest_reply', 'interest.mail.internal', 'interest.mail.receipt',
          'portal.mail.notification', 'portal.mail.message', 'portal.mail.viewing'))
    UNION ALL
    SELECT 'webhook_delivery', status <> 'DEAD_LETTER', attempts > 1 OR status = 'FAILED',
      status = 'DEAD_LETTER', "createdAt" AT TIME ZONE 'UTC'
    FROM public."WebhookDelivery" WHERE status IN ('PENDING', 'FAILED', 'DEAD_LETTER')
    UNION ALL
    SELECT 'accounting_inbound', "processingState" <> 'DEAD_LETTER',
      "processingAttempts" > 1 OR "processingState" = 'FAILED', "processingState" = 'DEAD_LETTER',
      "createdAt" AT TIME ZONE 'UTC'
    FROM public."InboundWebhookEvent" WHERE "signatureValid"
      AND "processingState" IN ('PENDING', 'PROCESSING', 'FAILED', 'DEAD_LETTER')
    UNION ALL
    SELECT 'integration_sync', status IN ('PENDING', 'RUNNING'), "workerAttempts" > 1,
      status IN ('FAILED', 'COMPLETED_WITH_ERRORS'), "createdAt" AT TIME ZONE 'UTC'
    FROM public."IntegrationSyncJob" WHERE status IN ('PENDING', 'RUNNING', 'FAILED', 'COMPLETED_WITH_ERRORS')
  )
  SELECT q.name, count(*) FILTER (WHERE j.is_pending),
    count(*) FILTER (WHERE j.is_pending AND j.is_retry),
    count(*) FILTER (WHERE j.is_terminal), min(j.created_at) FILTER (WHERE j.is_pending)
  FROM queue_names q LEFT JOIN jobs j ON j.name = q.name
  GROUP BY q.name ORDER BY q.name
$$;

COMMIT;
