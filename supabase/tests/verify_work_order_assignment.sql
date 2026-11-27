BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  request_id text;
  order_receipt jsonb;
  retry_receipt jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  INSERT INTO public."Organization" (id, name, "legalName")
  VALUES (org_id, 'Maintenance test', 'Maintenance test AB');

  request_id := public.create_maintenance_request(
    org_id, NULL, NULL, NULL, 'VVS', NULL, NULL, 'Läcka', 'Läcka i rör',
    'NORMAL', NULL, NULL, NULL, false, false, false, NULL
  )->>'id';

  BEGIN
    PERFORM public.assign_maintenance_work_order(
      org_id, request_id, 'missing-supplier', NULL, 'Laga rör', 'Byt koppling',
      'NORMAL', NULL, NULL, NULL
    );
    RAISE EXCEPTION 'expected_supplier_not_found';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'supplier_not_found' THEN RAISE; END IF;
  END;

  IF (SELECT "status" FROM public."MaintenanceRequest" WHERE id = request_id) <> 'RECEIVED'
     OR EXISTS (SELECT 1 FROM public."WorkOrder" WHERE "requestId" = request_id) THEN
    RAISE EXCEPTION 'failed_assignment_wrote_data';
  END IF;

  order_receipt := public.assign_maintenance_work_order(
    org_id, request_id, NULL, NULL, 'Laga rör', 'Byt koppling', 'NORMAL', NULL, NULL, NULL
  );
  retry_receipt := public.assign_maintenance_work_order(
    org_id, request_id, NULL, NULL, 'Laga rör', 'Byt koppling', 'NORMAL', NULL, NULL, NULL
  );
  IF order_receipt IS DISTINCT FROM retry_receipt || '{"maintenanceStatusChanged":true}'::jsonb
     OR (SELECT "status" FROM public."MaintenanceRequest" WHERE id = request_id) <> 'ASSIGNED'
     OR (SELECT count(*) FROM public."WorkOrder" WHERE "requestId" = request_id) <> 1
     OR (SELECT count(*) FROM public."MaintenanceStatusEvent" WHERE "requestId" = request_id) <> 3
     OR NOT EXISTS (
       SELECT 1 FROM public."MaintenanceStatusEvent"
       WHERE "requestId" = request_id AND "fromStatus" = 'RECEIVED' AND "toStatus" = 'CONFIRMED'
     )
     OR NOT EXISTS (
       SELECT 1 FROM public."MaintenanceStatusEvent"
       WHERE "requestId" = request_id AND "fromStatus" = 'CONFIRMED' AND "toStatus" = 'ASSIGNED'
     ) THEN
    RAISE EXCEPTION 'maintenance_work_order_was_not_assigned_atomically';
  END IF;
END
$test$;

ROLLBACK;
