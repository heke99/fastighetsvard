BEGIN;

CREATE FUNCTION public.create_current_maintenance_work_order(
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

COMMIT;
