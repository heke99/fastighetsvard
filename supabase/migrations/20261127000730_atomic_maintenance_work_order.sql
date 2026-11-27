BEGIN;

CREATE FUNCTION public.assign_maintenance_work_order(
  p_organization_id text,
  p_request_id text,
  p_supplier_id text,
  p_assignee_user_id text,
  p_title text,
  p_description text,
  p_priority public."MaintenancePriority",
  p_access_info text,
  p_scheduled_at timestamp without time zone,
  p_actor_user_id text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_status public."MaintenanceStatus";
  v_existing public."WorkOrder"%ROWTYPE;
  v_order jsonb;
  v_comment text;
BEGIN
  SELECT "status" INTO v_status FROM public."MaintenanceRequest"
  WHERE "id" = p_request_id AND "organizationId" = p_organization_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'maintenance_request_not_found'; END IF;

  SELECT * INTO v_existing FROM public."WorkOrder"
  WHERE "requestId" = p_request_id AND "organizationId" = p_organization_id
  ORDER BY "orderNumber", "id" LIMIT 1;

  IF FOUND THEN
    IF (v_existing."supplierId", v_existing."assigneeUserId", v_existing."title",
        v_existing."description", v_existing."priority", v_existing."accessInfo", v_existing."scheduledAt")
      IS DISTINCT FROM
       (p_supplier_id, p_assignee_user_id, p_title, p_description,
        COALESCE(p_priority, 'NORMAL'), p_access_info, p_scheduled_at::timestamp(3))
    THEN
      RAISE EXCEPTION 'maintenance_work_order_exists';
    END IF;
    v_order := jsonb_build_object('id', v_existing."id", 'orderNumber', v_existing."orderNumber",
                                 'status', v_existing."status");
  ELSE
    IF v_status IN ('CLOSED', 'REJECTED') THEN
      RAISE EXCEPTION 'maintenance_work_order_closed';
    END IF;
    v_order := public.create_work_order(
      p_organization_id, p_request_id, p_supplier_id, p_assignee_user_id,
      p_title, p_description, p_priority, p_access_info, p_scheduled_at, p_actor_user_id
    );
  END IF;

  v_comment := 'Arbetsorder #' || (v_order->>'orderNumber') || ' skapad';
  IF v_status = 'RECEIVED' THEN
    PERFORM public.change_maintenance_status(
      p_organization_id, p_request_id, 'RECEIVED', 'CONFIRMED', v_comment, p_actor_user_id
    );
    v_status := 'CONFIRMED';
  END IF;
  IF v_status IN ('CONFIRMED', 'ASSESSING') THEN
    PERFORM public.change_maintenance_status(
      p_organization_id, p_request_id, v_status, 'ASSIGNED', v_comment, p_actor_user_id
    );
    RETURN v_order || '{"maintenanceStatusChanged":true}'::jsonb;
  END IF;

  RETURN v_order;
END
$function$;

REVOKE ALL ON FUNCTION public.assign_maintenance_work_order(
  text,text,text,text,text,text,public."MaintenancePriority",text,timestamp without time zone,text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_maintenance_work_order(
  text,text,text,text,text,text,public."MaintenancePriority",text,timestamp without time zone,text
) TO service_role;

COMMIT;
