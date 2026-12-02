BEGIN;

DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  actor_auth uuid := gen_random_uuid();
  denied_auth uuid := gen_random_uuid();
  order_id text := org || '-order';
  previous_order_id text := org || '-legacy';
  receipt jsonb;
BEGIN
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (org, 'Invoice test', 'Invoice test AB');
  INSERT INTO auth.users (id,email) VALUES (actor_auth,org||'-writer@example.test'),(denied_auth,org||'-reader@example.test');
  INSERT INTO public."User" (id,"organizationId","authUserId",email,"isActive","emailVerifiedAt") VALUES
    (org||'-writer',org,actor_auth,org||'-writer@example.test',true,CURRENT_TIMESTAMP),
    (org||'-reader',org,denied_auth,org||'-reader@example.test',true,CURRENT_TIMESTAMP);
  INSERT INTO public."Role" (id,"organizationId",name,slug) VALUES (org||'-role',org,'Test writer',org||'-role');
  INSERT INTO public."RolePermission" ("roleId",permission) VALUES (org||'-role','workorders:update');
  INSERT INTO public."UserRole" ("userId","roleId") VALUES (org||'-writer',org||'-role');
  INSERT INTO public."WorkOrder" (id,"organizationId","orderNumber",status,title,description) VALUES
    (order_id,org,1,'APPROVED','Synthetic order','Invoice workflow'),
    (previous_order_id,org,2,'APPROVED','Synthetic legacy order','Missing invoice reference');
  ALTER TABLE public."WorkOrder" DISABLE TRIGGER work_order_invoice_reference;
  UPDATE public."WorkOrder" SET status='INVOICED' WHERE id=previous_order_id;
  ALTER TABLE public."WorkOrder" ENABLE TRIGGER work_order_invoice_reference;
  IF NOT (SELECT "invoiceReferenceMissing" FROM public."WorkOrder" WHERE id=previous_order_id) THEN
    RAISE EXCEPTION 'legacy_order_not_flagged';
  END IF;

  EXECUTE 'SET LOCAL ROLE service_role';
  BEGIN
    PERFORM public.change_work_order_status(org,order_id,'APPROVED','INVOICED',org||'-writer',NULL,NULL,NULL,NULL,NULL,NULL,NULL);
    RAISE EXCEPTION 'missing_reference_accepted_by_legacy_signature';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM <> 'work_order_invoice_reference_required' THEN RAISE; END IF;
  END;
  EXECUTE 'RESET ROLE';

  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',denied_auth)::text,true);
  BEGIN
    PERFORM public.current_staff_invoice_work_order(order_id,'APPROVED','INV-77');
    RAISE EXCEPTION 'unprivileged_invoice_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',actor_auth)::text,true);
  BEGIN
    PERFORM public.current_staff_invoice_work_order(order_id,'APPROVED',' ');
    RAISE EXCEPTION 'blank_invoice_reference_accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  receipt := public.current_staff_invoice_work_order(order_id,'APPROVED',' INV-77 ');
  IF receipt->>'status' IS DISTINCT FROM 'INVOICED'
    OR public.current_staff_invoice_work_order(order_id,'APPROVED','INV-77')->>'status' IS DISTINCT FROM 'INVOICED' THEN
    RAISE EXCEPTION 'invoice_receipt_not_reusable';
  END IF;
  BEGIN
    PERFORM public.current_staff_invoice_work_order(order_id,'APPROVED','INV-78');
    RAISE EXCEPTION 'stale_invoice_reference_overwritten';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  PERFORM public.current_staff_invoice_work_order(previous_order_id,'INVOICED','LEGACY-2');
  EXECUTE 'RESET ROLE';
  IF NOT EXISTS (SELECT 1 FROM public."WorkOrder" WHERE id=order_id AND status='INVOICED' AND "invoiceReference"='INV-77')
    OR (SELECT "invoiceReferenceMissing" FROM public."WorkOrder" WHERE id=previous_order_id)
    OR (SELECT count(*) FROM public."AuditEvent" WHERE "entityId"=order_id AND action='work_order_invoice_reference') <> 1 THEN
    RAISE EXCEPTION 'invoice_status_reference_and_audit_not_saved_once';
  END IF;
END;
$test$;

ROLLBACK;
