BEGIN;

CREATE FUNCTION public.change_work_order_status(
  p_organization_id text,
  p_work_order_id text,
  p_expected_status public."WorkOrderStatus",
  p_to_status public."WorkOrderStatus",
  p_actor_user_id text,
  p_supplier_id text,
  p_time_reported numeric,
  p_materials_used text,
  p_cost numeric,
  p_notes text,
  p_scheduled_at timestamp without time zone,
  p_offered_supplier_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_order public."WorkOrder"%ROWTYPE;
  v_allowed boolean := false;
  v_effective_supplier_id text;
  v_request_id text;
  v_request_status public."MaintenanceStatus";
  v_original_request_status public."MaintenanceStatus";
  v_comment text;
  v_all_done boolean;
BEGIN
  SELECT "requestId" INTO v_request_id FROM public."WorkOrder"
  WHERE "id" = p_work_order_id AND "organizationId" = p_organization_id
    AND (p_supplier_id IS NULL OR "supplierId" = p_supplier_id);

  IF v_request_id IS NOT NULL THEN
    -- Serialize sibling orders and use the same lock order as order creation.
    SELECT "status" INTO v_request_status FROM public."MaintenanceRequest"
    WHERE "id" = v_request_id AND "organizationId" = p_organization_id
    FOR UPDATE;
  END IF;

  SELECT * INTO v_order
  FROM public."WorkOrder"
  WHERE "id" = p_work_order_id
    AND "organizationId" = p_organization_id
    AND (p_supplier_id IS NULL OR "supplierId" = p_supplier_id)
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'work_order_not_found'; END IF;
  IF p_expected_status IS NOT NULL AND v_order."status" <> p_expected_status THEN
    RAISE EXCEPTION 'optimistic_lock_conflict';
  END IF;
  IF p_supplier_id IS NOT NULL AND p_to_status IN ('APPROVED','INVOICED','CANCELLED') THEN
    RAISE EXCEPTION 'supplier_status_forbidden';
  END IF;

  v_allowed := CASE v_order."status"
    WHEN 'CREATED' THEN p_to_status = ANY(ARRAY['OFFERED','BOOKED','IN_PROGRESS','CANCELLED']::public."WorkOrderStatus"[])
    WHEN 'OFFERED' THEN p_to_status = ANY(ARRAY['ACCEPTED','REJECTED','CANCELLED']::public."WorkOrderStatus"[])
    WHEN 'ACCEPTED' THEN p_to_status = ANY(ARRAY['BOOKED','IN_PROGRESS','CANCELLED']::public."WorkOrderStatus"[])
    WHEN 'REJECTED' THEN p_to_status = ANY(ARRAY['OFFERED','CANCELLED']::public."WorkOrderStatus"[])
    WHEN 'BOOKED' THEN p_to_status = ANY(ARRAY['IN_PROGRESS','CANCELLED']::public."WorkOrderStatus"[])
    WHEN 'IN_PROGRESS' THEN p_to_status = ANY(ARRAY['DONE','CANCELLED']::public."WorkOrderStatus"[])
    WHEN 'DONE' THEN p_to_status = ANY(ARRAY['APPROVED','IN_PROGRESS']::public."WorkOrderStatus"[])
    WHEN 'APPROVED' THEN p_to_status = 'INVOICED'
    ELSE false
  END;
  IF NOT v_allowed THEN RAISE EXCEPTION 'invalid_work_order_transition'; END IF;

  IF p_to_status = 'BOOKED' AND COALESCE(p_scheduled_at, v_order."scheduledAt") IS NULL THEN
    RAISE EXCEPTION 'work_order_schedule_required';
  END IF;

  v_effective_supplier_id := v_order."supplierId";
  IF p_to_status = 'OFFERED' THEN
    IF p_supplier_id IS NOT NULL THEN RAISE EXCEPTION 'supplier_status_forbidden'; END IF;
    v_effective_supplier_id := COALESCE(p_offered_supplier_id, v_order."supplierId");
    IF v_effective_supplier_id IS NULL THEN RAISE EXCEPTION 'work_order_supplier_required'; END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public."Supplier"
      WHERE "id" = v_effective_supplier_id AND "organizationId" = p_organization_id AND "isActive"
    ) THEN RAISE EXCEPTION 'supplier_not_found'; END IF;
  END IF;

  UPDATE public."WorkOrder"
  SET "status" = p_to_status,
      "supplierId" = v_effective_supplier_id,
      "completedAt" = CASE WHEN p_to_status = 'DONE' THEN CURRENT_TIMESTAMP ELSE "completedAt" END,
      "timeReported" = COALESCE(p_time_reported, "timeReported"),
      "materialsUsed" = COALESCE(p_materials_used, "materialsUsed"),
      "cost" = COALESCE(p_cost, "cost"),
      "notes" = COALESCE(p_notes, "notes"),
      "scheduledAt" = COALESCE(p_scheduled_at, "scheduledAt"),
      "approvedByUserId" = CASE WHEN p_to_status = 'APPROVED' THEN p_actor_user_id ELSE "approvedByUserId" END,
      "approvedAt" = CASE WHEN p_to_status = 'APPROVED' THEN CURRENT_TIMESTAMP ELSE "approvedAt" END
  WHERE "id" = p_work_order_id;

  PERFORM public.write_audit_event(
    p_organization_id, 'status_change', 'work_order', p_work_order_id,
    jsonb_build_object('status', v_order."status", 'supplierId', v_order."supplierId"),
    jsonb_build_object('status', p_to_status, 'supplierId', v_effective_supplier_id),
    'user', p_actor_user_id
  );
  v_original_request_status := v_request_status;
  v_comment := 'Status uppdaterad via arbetsorder #' || v_order."orderNumber";
  IF v_request_status IS NOT NULL AND p_to_status IN ('BOOKED', 'IN_PROGRESS', 'DONE') THEN
    IF v_request_status = 'RECEIVED' THEN
      PERFORM public.change_maintenance_status(
        p_organization_id, v_request_id, v_request_status, 'CONFIRMED', v_comment, p_actor_user_id
      );
      v_request_status := 'CONFIRMED';
    ELSIF v_request_status = 'DONE' AND v_order."status" = 'DONE' AND p_to_status = 'IN_PROGRESS' THEN
      PERFORM public.change_maintenance_status(
        p_organization_id, v_request_id, v_request_status, 'REOPENED', v_comment, p_actor_user_id
      );
      v_request_status := 'REOPENED';
    END IF;
    IF v_request_status IN ('CONFIRMED', 'ASSESSING', 'NEEDS_INFO', 'REOPENED') THEN
      PERFORM public.change_maintenance_status(
        p_organization_id, v_request_id, v_request_status, 'ASSIGNED', v_comment, p_actor_user_id
      );
      v_request_status := 'ASSIGNED';
    END IF;
    IF p_to_status = 'BOOKED' AND v_request_status = 'ASSIGNED' THEN
      PERFORM public.change_maintenance_status(
        p_organization_id, v_request_id, v_request_status, 'BOOKED', v_comment, p_actor_user_id
      );
      v_request_status := 'BOOKED';
    ELSIF p_to_status IN ('IN_PROGRESS', 'DONE') AND v_request_status IN ('ASSIGNED', 'BOOKED') THEN
      PERFORM public.change_maintenance_status(
        p_organization_id, v_request_id, v_request_status, 'IN_PROGRESS', v_comment, p_actor_user_id
      );
      v_request_status := 'IN_PROGRESS';
    END IF;
  END IF;

  IF p_to_status IN ('DONE', 'CANCELLED') AND v_request_status IN (
    'IN_PROGRESS', 'WAITING_TENANT', 'WAITING_CONTRACTOR', 'WAITING_MATERIAL'
  ) THEN
    SELECT EXISTS (
      SELECT 1 FROM public."WorkOrder"
      WHERE "requestId" = v_request_id AND "organizationId" = p_organization_id
        AND "status" IN ('DONE', 'APPROVED', 'INVOICED')
    ) AND NOT EXISTS (
      SELECT 1 FROM public."WorkOrder"
      WHERE "requestId" = v_request_id AND "organizationId" = p_organization_id
        AND "status" NOT IN ('DONE', 'APPROVED', 'INVOICED', 'CANCELLED')
    ) INTO v_all_done;
    IF v_all_done THEN
      PERFORM public.change_maintenance_status(
        p_organization_id, v_request_id, v_request_status, 'DONE', v_comment, p_actor_user_id
      );
      v_request_status := 'DONE';
    END IF;
  END IF;

  IF p_to_status = 'CANCELLED' AND v_request_status = 'BOOKED' AND NOT EXISTS (
    SELECT 1 FROM public."WorkOrder"
    WHERE "requestId" = v_request_id AND "organizationId" = p_organization_id
      AND "status" = 'BOOKED'
  ) THEN
    PERFORM public.change_maintenance_status(
      p_organization_id, v_request_id, v_request_status, 'ASSIGNED', v_comment, p_actor_user_id
    );
    v_request_status := 'ASSIGNED';
  END IF;

  RETURN jsonb_build_object(
    'id', p_work_order_id, 'status', p_to_status, 'maintenanceRequestId', v_request_id,
    'maintenanceStatus', CASE WHEN v_request_status IS DISTINCT FROM v_original_request_status
                             THEN v_request_status END
  );
END
$function$;

-- Preserve the existing RPC during a rolling application update.
CREATE OR REPLACE FUNCTION public.change_work_order_status(
  p_organization_id text,
  p_work_order_id text,
  p_expected_status public."WorkOrderStatus",
  p_to_status public."WorkOrderStatus",
  p_actor_user_id text,
  p_supplier_id text,
  p_time_reported numeric,
  p_materials_used text,
  p_cost numeric,
  p_notes text,
  p_scheduled_at timestamp without time zone
) RETURNS jsonb
LANGUAGE sql
SET search_path = public, pg_temp
AS $function$
  SELECT public.change_work_order_status(
    p_organization_id, p_work_order_id, p_expected_status, p_to_status,
    p_actor_user_id, p_supplier_id, p_time_reported, p_materials_used,
    p_cost, p_notes, p_scheduled_at, NULL::text
  );
$function$;

REVOKE ALL ON FUNCTION public.change_work_order_status(
  text,text,public."WorkOrderStatus",public."WorkOrderStatus",text,text,
  numeric,text,numeric,text,timestamp without time zone,text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.change_work_order_status(
  text,text,public."WorkOrderStatus",public."WorkOrderStatus",text,text,
  numeric,text,numeric,text,timestamp without time zone,text
) TO service_role;

COMMIT;
