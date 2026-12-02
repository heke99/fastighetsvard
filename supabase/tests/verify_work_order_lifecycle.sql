BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  supplier_id text := gen_random_uuid()::text;
  request_id text;
  order_id text;
  sibling_id text;
  attempt integer;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  INSERT INTO public."Organization" (id, name, "legalName")
  VALUES (org_id, 'Maintenance test', 'Maintenance test AB');
  INSERT INTO public."Supplier" (id, "organizationId", name)
  VALUES (supplier_id, org_id, 'Testentreprenör');

  request_id := public.create_maintenance_request(
    org_id, NULL, NULL, NULL, 'VVS', NULL, NULL, 'Läcka', 'Läcka i rör',
    'NORMAL', NULL, NULL, NULL, false, false, false, NULL
  )->>'id';
  order_id := public.assign_maintenance_work_order(
    org_id, request_id, NULL, NULL, 'Laga rör', 'Byt koppling', 'NORMAL', NULL, NULL, NULL
  )->>'id';
  sibling_id := public.create_work_order(
    org_id, request_id, NULL, NULL, 'Torka golv', 'Torka vatten', 'NORMAL', NULL, NULL, NULL
  )->>'id';

  BEGIN
    PERFORM public.change_work_order_status(
      org_id, order_id, 'CREATED', 'OFFERED', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
    );
    RAISE EXCEPTION 'expected_work_order_supplier_required';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'work_order_supplier_required' THEN RAISE; END IF;
  END;
  PERFORM public.change_work_order_status(
    org_id, order_id, 'CREATED', 'OFFERED', NULL, NULL, NULL, NULL, NULL, NULL, NULL, supplier_id
  );
  PERFORM public.change_work_order_status(
    org_id, order_id, 'OFFERED', 'ACCEPTED', NULL, supplier_id, NULL, NULL, NULL, NULL, NULL, NULL
  );
  BEGIN
    PERFORM public.change_work_order_status(
      org_id, order_id, 'ACCEPTED', 'BOOKED', NULL, supplier_id, NULL, NULL, NULL, NULL, NULL, NULL
    );
    RAISE EXCEPTION 'expected_work_order_schedule_required';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'work_order_schedule_required' THEN RAISE; END IF;
  END;
  FOR attempt IN 1..2 LOOP
    BEGIN
      PERFORM public.change_work_order_status(org_id,order_id,'ACCEPTED','BOOKED',NULL,
        CASE WHEN attempt=1 THEN supplier_id ELSE NULL END,NULL,NULL,NULL,NULL,
        (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - interval '1 day',NULL);
      RAISE EXCEPTION 'past_initial_booking_accepted';
    EXCEPTION WHEN invalid_parameter_value THEN
      IF SQLERRM <> 'work_order_schedule_in_past' THEN RAISE; END IF;
    END;
    IF (SELECT status FROM public."WorkOrder" WHERE id=order_id) <> 'ACCEPTED'
      OR (SELECT status FROM public."MaintenanceRequest" WHERE id=request_id) = 'BOOKED'
    THEN RAISE EXCEPTION 'past_booking_changed_state'; END IF;
  END LOOP;
  PERFORM public.change_work_order_status(
    org_id, order_id, 'ACCEPTED', 'BOOKED', NULL, supplier_id, NULL, NULL, NULL, NULL, LOCALTIMESTAMP + interval '1 day', NULL
  );
  IF (SELECT "status" FROM public."MaintenanceRequest" WHERE id = request_id) <> 'BOOKED' THEN
    RAISE EXCEPTION 'maintenance_should_be_booked';
  END IF;
  BEGIN
    PERFORM public.change_work_order_status(org_id,order_id,'BOOKED','BOOKED',NULL,supplier_id,NULL,NULL,NULL,NULL,LOCALTIMESTAMP - interval '1 day',NULL);
    RAISE EXCEPTION 'past_booking_accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM public.change_work_order_status(org_id,order_id,'BOOKED','BOOKED',NULL,supplier_id,NULL,NULL,NULL,NULL,LOCALTIMESTAMP + interval '2 days',NULL);
  PERFORM public.change_work_order_status(
    org_id, order_id, 'BOOKED', 'IN_PROGRESS', NULL, supplier_id, NULL, NULL, NULL, NULL, NULL, NULL
  );
  BEGIN
    PERFORM public.change_work_order_status(org_id,order_id,'IN_PROGRESS','DONE',NULL,supplier_id,-1,NULL,-10,NULL,NULL,NULL);
    RAISE EXCEPTION 'invalid_work_report_accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM public.change_work_order_status(
    org_id, order_id, 'IN_PROGRESS', 'DONE', NULL, supplier_id, 1, 'packning', 10, 'Bytt koppling', NULL, NULL
  );
  IF (SELECT "status" FROM public."MaintenanceRequest" WHERE id = request_id) <> 'IN_PROGRESS' THEN
    RAISE EXCEPTION 'maintenance_should_wait_for_sibling';
  END IF;
  PERFORM public.change_work_order_status(
    org_id, sibling_id, 'CREATED', 'IN_PROGRESS', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
  );
  PERFORM public.change_work_order_status(
    org_id, sibling_id, 'IN_PROGRESS', 'DONE', NULL, NULL, 1, NULL, NULL, NULL, NULL, NULL
  );
  IF (SELECT "status" FROM public."MaintenanceRequest" WHERE id = request_id) <> 'DONE' THEN
    RAISE EXCEPTION 'maintenance_should_be_done';
  END IF;
  IF (SELECT "completedAt" FROM public."WorkOrder" WHERE id=order_id) IS NULL THEN
    RAISE EXCEPTION 'completion_not_recorded';
  END IF;
  PERFORM public.change_work_order_status(org_id,order_id,'DONE','IN_PROGRESS',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
  IF (SELECT "completedAt" FROM public."WorkOrder" WHERE id=order_id) IS NOT NULL THEN
    RAISE EXCEPTION 'work_order_completion_not_reset';
  END IF;
  PERFORM public.change_work_order_status(org_id,order_id,'IN_PROGRESS','DONE',NULL,NULL,1,NULL,NULL,NULL,NULL,NULL);
  IF (SELECT "completedAt" FROM public."WorkOrder" WHERE id=order_id) IS NULL THEN
    RAISE EXCEPTION 'work_order_completion_not_restored';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."WorkOrder" WHERE id = order_id
    AND "materialsUsed" = 'packning' AND cost = 10 AND notes = 'Bytt koppling') THEN
    RAISE EXCEPTION 'legacy_report_fields_not_preserved';
  END IF;
  PERFORM public.change_work_order_status(org_id,order_id,'DONE','IN_PROGRESS',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
  EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM public.change_work_order_status(
    org_id, order_id, 'IN_PROGRESS', 'DONE', NULL, supplier_id, 2, NULL, NULL, 'Ny rapport', NULL, NULL, true
  );
  EXECUTE 'RESET ROLE';
  IF NOT EXISTS (SELECT 1 FROM public."WorkOrder" WHERE id = order_id
    AND "timeReported" = 2 AND "materialsUsed" IS NULL AND cost IS NULL AND notes = 'Ny rapport') THEN
    RAISE EXCEPTION 'confirmed_report_did_not_replace_fields';
  END IF;
  PERFORM public.change_maintenance_status(org_id,request_id,'DONE','CLOSED','First close',NULL);
  IF (SELECT "closedAt" FROM public."MaintenanceRequest" WHERE id=request_id) IS NULL THEN
    RAISE EXCEPTION 'maintenance_close_time_missing';
  END IF;
  PERFORM public.change_maintenance_status(org_id,request_id,'CLOSED','REOPENED','Reopen',NULL);
  IF (SELECT "closedAt" FROM public."MaintenanceRequest" WHERE id=request_id) IS NOT NULL THEN
    RAISE EXCEPTION 'maintenance_close_time_not_reset';
  END IF;
  PERFORM public.change_maintenance_status(org_id,request_id,'REOPENED','IN_PROGRESS',NULL,NULL);
  PERFORM public.change_maintenance_status(org_id,request_id,'IN_PROGRESS','DONE',NULL,NULL);
  PERFORM public.change_maintenance_status(org_id,request_id,'DONE','CLOSED','Second close',NULL);
  IF (SELECT "closedAt" FROM public."MaintenanceRequest" WHERE id=request_id) IS NULL
    OR (SELECT count(*) FROM public."MaintenanceStatusEvent" WHERE "requestId"=request_id AND "toStatus"='CLOSED') <> 2
  THEN RAISE EXCEPTION 'maintenance_current_or_historical_close_missing'; END IF;
END
$test$;

ROLLBACK;