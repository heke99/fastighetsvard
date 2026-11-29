BEGIN;

CREATE FUNCTION public.rebook_work_order(
  p_organization_id text,
  p_work_order_id text,
  p_actor_user_id text,
  p_supplier_id text,
  p_expected_scheduled_at timestamp without time zone,
  p_scheduled_at timestamp without time zone
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_request_id text;
  v_order public."WorkOrder"%ROWTYPE;
BEGIN
  PERFORM public.assert_service_role();

  SELECT "requestId" INTO v_request_id
  FROM public."WorkOrder"
  WHERE id = p_work_order_id AND "organizationId" = p_organization_id
    AND (p_supplier_id IS NULL OR "supplierId" = p_supplier_id);

  -- Match the lock order in the canonical work-order transition.
  IF v_request_id IS NOT NULL THEN
    PERFORM 1 FROM public."MaintenanceRequest"
    WHERE id = v_request_id AND "organizationId" = p_organization_id
    FOR UPDATE;
  END IF;

  SELECT * INTO v_order
  FROM public."WorkOrder"
  WHERE id = p_work_order_id AND "organizationId" = p_organization_id
    AND (p_supplier_id IS NULL OR "supplierId" = p_supplier_id)
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'work_order_not_found'; END IF;
  IF v_order.status <> 'BOOKED' OR p_expected_scheduled_at IS NULL
     OR v_order."scheduledAt" IS DISTINCT FROM p_expected_scheduled_at THEN
    RAISE EXCEPTION 'optimistic_lock_conflict';
  END IF;

  RETURN public.change_work_order_status(
    p_organization_id, p_work_order_id, 'BOOKED', 'BOOKED',
    p_actor_user_id, p_supplier_id, NULL, NULL, NULL, NULL, p_scheduled_at, NULL
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rebook_work_order(text, text, text, text, timestamp, timestamp)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rebook_work_order(text, text, text, text, timestamp, timestamp)
  TO service_role;

COMMIT;
