BEGIN;

-- The existing signature retains patch semantics for deployed clients.
CREATE OR REPLACE FUNCTION public.change_work_order_status(p_organization_id text,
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
  p_offered_supplier_id text,
  p_replace_report boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_receipt jsonb;
BEGIN
  IF p_replace_report IS DISTINCT FROM true OR p_to_status IS DISTINCT FROM 'DONE' THEN
    RAISE EXCEPTION 'work_order_report_invalid' USING ERRCODE = '22023';
  END IF;

  -- The existing command checks scope and status, locks the row, and writes audit.
  v_receipt := public.change_work_order_status(
    p_organization_id, p_work_order_id, p_expected_status, p_to_status,
    p_actor_user_id, p_supplier_id, p_time_reported, p_materials_used, p_cost,
    p_notes, p_scheduled_at, p_offered_supplier_id
  );

  UPDATE public."WorkOrder"
  SET "materialsUsed" = p_materials_used, "cost" = p_cost, "notes" = p_notes
  WHERE id = p_work_order_id AND "organizationId" = p_organization_id
    AND ("materialsUsed", "cost", "notes") IS DISTINCT FROM (p_materials_used, p_cost, p_notes);

  RETURN v_receipt;
END
$function$;

REVOKE ALL ON FUNCTION public.change_work_order_status(text, text, public."WorkOrderStatus", public."WorkOrderStatus", text, text, numeric, text, numeric, text, timestamp without time zone, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_work_order_status(text, text, public."WorkOrderStatus", public."WorkOrderStatus", text, text, numeric, text, numeric, text, timestamp without time zone, text, boolean) TO service_role;

COMMIT;
