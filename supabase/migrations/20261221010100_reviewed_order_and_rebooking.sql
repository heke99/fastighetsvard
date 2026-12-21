BEGIN;

ALTER TABLE public."WorkOrder" ADD COLUMN "reviewVersion" integer NOT NULL DEFAULT 1;

-- The canonical writers lock the parent before the order. The status trigger
-- runs after the parent's row lock and sees the final state of sibling orders.
CREATE FUNCTION public.guard_request_completion()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('DONE','QUALITY_CHECK','CLOSED','REJECTED')
     AND EXISTS (
       SELECT 1 FROM public."WorkOrder" w WHERE w."requestId"=NEW.id
       AND w."organizationId"=NEW."organizationId" AND w.status NOT IN ('CANCELLED','DONE','APPROVED','INVOICED')
     ) THEN
    RAISE EXCEPTION 'maintenance_open_orders' USING ERRCODE='PT409';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_request_completion() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_request_completion() TO service_role;
CREATE TRIGGER request_completion_guard BEFORE UPDATE OF status ON public."MaintenanceRequest"
FOR EACH ROW EXECUTE FUNCTION public.guard_request_completion();

CREATE FUNCTION public.advance_order_review()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  -- A DONE request is reopened by the existing order command. Other final
  -- states need an explicit reopening with a reason before further work.
  IF NEW.status IN ('CREATED','OFFERED','ACCEPTED','REJECTED','BOOKED','IN_PROGRESS')
     AND EXISTS (
       SELECT 1 FROM public."MaintenanceRequest" r WHERE r.id=NEW."requestId"
       AND r."organizationId"=NEW."organizationId" AND r.status IN ('CLOSED','QUALITY_CHECK','REJECTED')
       FOR UPDATE
     ) THEN
    RAISE EXCEPTION 'maintenance_reopen_first' USING ERRCODE='PT409';
  END IF;
  IF TG_OP='UPDATE' THEN NEW."reviewVersion" := OLD."reviewVersion" + 1; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.advance_order_review() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.advance_order_review() TO service_role;
CREATE TRIGGER order_review_version BEFORE INSERT OR UPDATE ON public."WorkOrder"
FOR EACH ROW EXECUTE FUNCTION public.advance_order_review();

-- Staff and contractor commands present both the reviewed version and the
-- actual UTC slot. Never load a fresh version on behalf of a stale client.
CREATE FUNCTION public.change_work_order_status(
  p_organization_id text, p_work_order_id text, p_expected_status public."WorkOrderStatus",
  p_to_status public."WorkOrderStatus", p_actor_user_id text, p_supplier_id text,
  p_time_reported numeric, p_materials_used text, p_cost numeric, p_notes text,
  p_scheduled_at timestamp, p_offered_supplier_id text, p_replace_report boolean,
  p_transactional_notifications boolean, p_expected_review_version integer,
  p_expected_scheduled_at timestamp
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  parent_id text;
  reviewed public."WorkOrder"%ROWTYPE;
BEGIN
  PERFORM public.assert_service_role();
  SELECT "requestId" INTO parent_id FROM public."WorkOrder"
    WHERE id=p_work_order_id AND "organizationId"=p_organization_id
      AND (p_supplier_id IS NULL OR "supplierId"=p_supplier_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'work_order_not_found'; END IF;
  PERFORM 1 FROM public."MaintenanceRequest"
    WHERE id=parent_id AND "organizationId"=p_organization_id FOR UPDATE;
  SELECT * INTO reviewed FROM public."WorkOrder"
    WHERE id=p_work_order_id AND "organizationId"=p_organization_id
      AND (p_supplier_id IS NULL OR "supplierId"=p_supplier_id) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'work_order_not_found'; END IF;
  IF reviewed."requestId" IS DISTINCT FROM parent_id OR reviewed.status IS DISTINCT FROM p_expected_status
    OR ((reviewed.status IN ('DONE','BOOKED') OR p_expected_review_version IS NOT NULL)
        AND reviewed."reviewVersion" IS DISTINCT FROM p_expected_review_version)
    OR (reviewed.status='BOOKED' AND (p_expected_scheduled_at IS NULL
        OR reviewed."scheduledAt" IS DISTINCT FROM p_expected_scheduled_at)) THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE='PT409';
  END IF;
  RETURN public.change_work_order_status(
    p_organization_id,p_work_order_id,p_expected_status,p_to_status,p_actor_user_id,p_supplier_id,
    p_time_reported,p_materials_used,p_cost,p_notes,p_scheduled_at,p_offered_supplier_id,
    p_replace_report,p_transactional_notifications);
END;
$$;
REVOKE ALL ON FUNCTION public.change_work_order_status(text,text,public."WorkOrderStatus",public."WorkOrderStatus",text,text,numeric,text,numeric,text,timestamp,text,boolean,boolean,integer,timestamp) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_work_order_status(text,text,public."WorkOrderStatus",public."WorkOrderStatus",text,text,numeric,text,numeric,text,timestamp,text,boolean,boolean,integer,timestamp) TO service_role;

-- A reschedule is not a request status change. Use the existing mail worker's
-- recipient checks, frozen message and retry identity without a fake transition.
CREATE FUNCTION public.queue_order_reschedule()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  request public."MaintenanceRequest"%ROWTYPE;
  recipient text;
  mail_id text;
  change_text text;
BEGIN
  SELECT * INTO request FROM public."MaintenanceRequest"
    WHERE id=NEW."requestId" AND "organizationId"=NEW."organizationId";
  IF NOT FOUND THEN RETURN NEW; END IF;
  change_text := 'Tidigare tid ' ||
    to_char(OLD."scheduledAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Stockholm','YYYY-MM-DD HH24:MI') ||
    '. Ny tid ' ||
    to_char(NEW."scheduledAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Stockholm','YYYY-MM-DD HH24:MI') || ' (svensk tid).';
  IF request."personId" IS NOT NULL THEN
    INSERT INTO public."Notification" ("organizationId","personId","eventType",title,body)
      VALUES (request."organizationId",request."personId",'maintenance_rebooked',
        'Ändrad besökstid för felanmälan #' || request."requestNumber",change_text);
    SELECT nullif(btrim(email),'') INTO recipient FROM public."Person"
      WHERE id=request."personId" AND "organizationId"=request."organizationId";
  ELSE
    SELECT nullif(btrim(email),'') INTO recipient FROM public."PublicIntake"
      WHERE "maintenanceRequestId"=request.id AND "organizationId"=request."organizationId" AND kind='maintenance';
  END IF;
  IF recipient IS NOT NULL THEN
    mail_id := public.enqueue_outbox_event(request."organizationId",'maintenance.mail.status',
      'maintenance_request',request.id,recipient,
      jsonb_build_object('status','Ändrad besökstid','event','maintenance_rebooked','scheduleChange',change_text),
      'maintenance/mail/rebook/' || NEW.id || '/' || NEW."reviewVersion");
    UPDATE public."OutboxEvent" SET "webhookEligible"=false WHERE id=mail_id;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.queue_order_reschedule() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queue_order_reschedule() TO service_role;
CREATE TRIGGER order_reschedule_mail AFTER UPDATE OF "scheduledAt" ON public."WorkOrder"
FOR EACH ROW WHEN (OLD.status='BOOKED' AND NEW.status='BOOKED'
  AND OLD."scheduledAt" IS NOT NULL AND NEW."scheduledAt" IS NOT NULL
  AND OLD."scheduledAt" IS DISTINCT FROM NEW."scheduledAt")
EXECUTE FUNCTION public.queue_order_reschedule();

COMMIT;
