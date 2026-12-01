BEGIN;

ALTER TABLE public."WorkOrder" ADD COLUMN "invoiceReferenceMissing" boolean
  GENERATED ALWAYS AS (status = 'INVOICED' AND nullif(btrim("invoiceReference"), '') IS NULL) STORED;
CREATE INDEX "WorkOrder_missing_invoice_reference_idx" ON public."WorkOrder" ("organizationId", id)
  WHERE "invoiceReferenceMissing";

CREATE FUNCTION public.guard_work_order_invoice_reference()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.status = 'INVOICED' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status OR
    OLD."invoiceReference" IS DISTINCT FROM NEW."invoiceReference") AND
    (NEW."invoiceReference" IS NULL OR length(btrim(NEW."invoiceReference")) NOT BETWEEN 1 AND 120) THEN
    RAISE EXCEPTION 'work_order_invoice_reference_required' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_work_order_invoice_reference() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_work_order_invoice_reference() TO service_role;
CREATE TRIGGER work_order_invoice_reference BEFORE INSERT OR UPDATE OF status, "invoiceReference" ON public."WorkOrder"
FOR EACH ROW EXECUTE FUNCTION public.guard_work_order_invoice_reference();

CREATE FUNCTION public.current_staff_invoice_work_order(
  p_work_order_id text, p_expected_status public."WorkOrderStatus", p_reference text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_org text := public.current_app_organization_id();
  v_actor text := public.current_app_user_id();
  v_reference text := btrim(p_reference);
  v_order public."WorkOrder"%ROWTYPE;
  v_request_id text;
  v_receipt jsonb;
BEGIN
  IF v_org IS NULL OR v_actor IS NULL OR NOT public.app_has_permission('workorders:update') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501';
  END IF;
  IF v_reference IS NULL OR length(v_reference) NOT BETWEEN 1 AND 120 OR v_reference ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'work_order_invoice_reference_required' USING ERRCODE='22023';
  END IF;

  -- Use the existing maintenance request → order lock sequence.
  SELECT "requestId" INTO v_request_id FROM public."WorkOrder"
    WHERE id=p_work_order_id AND "organizationId"=v_org;
  IF v_request_id IS NOT NULL THEN
    PERFORM 1 FROM public."MaintenanceRequest" WHERE id=v_request_id AND "organizationId"=v_org FOR UPDATE;
  END IF;
  SELECT * INTO v_order FROM public."WorkOrder" WHERE id=p_work_order_id AND "organizationId"=v_org FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'work_order_not_found' USING ERRCODE='P0002'; END IF;

  IF v_order.status = 'INVOICED' AND v_order."invoiceReference" = v_reference THEN
    RETURN jsonb_build_object('id', v_order.id, 'status', v_order.status);
  END IF;
  IF p_expected_status IS DISTINCT FROM v_order.status
    OR v_order.status NOT IN ('APPROVED','INVOICED')
    OR (v_order.status = 'INVOICED' AND nullif(btrim(v_order."invoiceReference"), '') IS NOT NULL) THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE='PT409';
  END IF;

  UPDATE public."WorkOrder" SET "invoiceReference"=v_reference WHERE id=v_order.id;
  IF v_order.status = 'APPROVED' THEN
    v_receipt := public.change_work_order_status(v_org,v_order.id,'APPROVED','INVOICED',v_actor,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
  ELSE
    v_receipt := jsonb_build_object('id', v_order.id, 'status', v_order.status);
  END IF;
  PERFORM public.write_audit_event(v_org,'work_order_invoice_reference','work_order',v_order.id,
    jsonb_build_object('invoiceReference',v_order."invoiceReference"),
    jsonb_build_object('invoiceReference',v_reference), 'user',v_actor);
  RETURN v_receipt;
END;
$$;
REVOKE ALL ON FUNCTION public.current_staff_invoice_work_order(text,public."WorkOrderStatus",text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_staff_invoice_work_order(text,public."WorkOrderStatus",text) TO authenticated;

COMMIT;
