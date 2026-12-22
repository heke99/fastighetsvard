BEGIN;

DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  property_id text := org_id || '-property';
  unit_id text := org_id || '-unit';
  person_id text := org_id || '-person';
  second_person_id text := org_id || '-other';
  contract_id text := org_id || '-contract';
  termination_id text := org_id || '-termination';
  move_out_id text := org_id || '-move-out';
  receipt jsonb;
  staff_auth uuid := gen_random_uuid();
  inspector_auth uuid := gen_random_uuid();
  booking_operation uuid := gen_random_uuid();
  first_time timestamptz := date_trunc('milliseconds', clock_timestamp()) + interval '2 days';
  next_time timestamptz := first_time + interval '1 day';
  projection jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  INSERT INTO public."Organization" (id, name, "legalName") VALUES (org_id, 'Test', 'Test AB');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary")
  VALUES (org_id, 'Test', org_id, 'Test AB', true);
  INSERT INTO public."Property" (id,"organizationId",name,address,city)
  VALUES (property_id, org_id, 'Test', 'Testgatan 1', 'Teststad');
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,status,address,city,rent)
  VALUES (unit_id, org_id, property_id, '1', 'OFFICE', 'PUBLISHED', 'Testgatan 1', 'Teststad', 5000);
  INSERT INTO public."Person" (id,"organizationId","firstName","lastName")
  VALUES (person_id, org_id, 'Test', 'Sökande'), (second_person_id, org_id, 'Andra', 'Sökande');
  UPDATE public."Unit" SET status = 'BLOCKED' WHERE id = unit_id;
  INSERT INTO public."Contract" (id,"organizationId","unitId","contractNumber",status,"startDate","endDate",rent)
  VALUES (contract_id, org_id, unit_id, 'Test', 'ACTIVE', CURRENT_DATE - 60, CURRENT_DATE - 1, 5000),
         (contract_id || '-next', org_id, unit_id, 'Next', 'SENT_FOR_SIGNING', CURRENT_DATE + 10, NULL, 5000);
  INSERT INTO public."Termination" (id,"organizationId","contractId","requestedByPersonId",
    "desiredMoveOutDate","earliestEndDate","effectiveEndDate",status)
  VALUES (termination_id, org_id, contract_id, person_id, CURRENT_DATE - 1, CURRENT_DATE - 1, CURRENT_DATE - 1, 'CONFIRMED');
  INSERT INTO public."MoveOutCase" (id,"organizationId","contractId","terminationId","unitId")
  VALUES (move_out_id, org_id, contract_id, termination_id, unit_id);
  INSERT INTO auth.users(id,email) VALUES
    (staff_auth,org_id||'-staff@example.invalid'),(inspector_auth,org_id||'-inspector@example.invalid');
  INSERT INTO public."User"(id,"authUserId","organizationId","personId",email,"isActive") VALUES
    (org_id||'-staff',staff_auth,org_id,NULL,org_id||'-staff@example.invalid',true),
    (org_id||'-inspector',inspector_auth,org_id,person_id,org_id||'-inspector@example.invalid',true);
  INSERT INTO public."Role"(id,"organizationId",name,slug) VALUES(org_id||'-role',org_id,'Move fixture','move-fixture');
  INSERT INTO public."RolePermission"("roleId",permission) VALUES(org_id||'-role','contracts:update');
  INSERT INTO public."UserRole"("userId","roleId") VALUES(org_id||'-staff',org_id||'-role');

  INSERT INTO public."RolePermission"("roleId",permission) VALUES
    (org_id||'-role','terminations:read'),(org_id||'-role','inspections:update');
  INSERT INTO public."Role"(id,"organizationId",name,slug) VALUES(org_id||'-ir',org_id,'Inspection fixture','inspector');
  INSERT INTO public."RolePermission"("roleId",permission) VALUES(org_id||'-ir','inspections:*');
  INSERT INTO public."UserRole"("userId","roleId") VALUES(org_id||'-inspector',org_id||'-ir');

  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff_auth)::text,true);
  projection:=public.current_inspection_assignments(ARRAY[termination_id]);
  IF projection#>>'{inspectors,0,id}' IS DISTINCT FROM org_id||'-inspector' THEN RAISE EXCEPTION 'missing inspector'; END IF;
  PERFORM public.assign_move_out_inspection(termination_id,'FINAL',org_id||'-inspector',1);
  BEGIN
    PERFORM public.assign_move_out_inspection(termination_id,'FINAL',NULL,1);
    RAISE EXCEPTION 'stale assignment accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',inspector_auth)::text,true);
  IF public.app_has_permission('contracts:update') THEN RAISE EXCEPTION 'unexpected contract permission'; END IF;
  projection:=public.current_inspection_work(0,10);
  IF projection->>'total' IS DISTINCT FROM '1' OR projection#>>'{items,0,inspection,type}' IS DISTINCT FROM 'FINAL'
    THEN RAISE EXCEPTION 'wrong assignment list %',projection; END IF;
  BEGIN
    PERFORM public.assign_move_out_inspection(termination_id,'PRE_MOVE_OUT',org_id||'-inspector',2);
    RAISE EXCEPTION 'inspector self-assigned';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.schedule_current_move_out_inspection(termination_id,'PRE_MOVE_OUT','book',first_time,2,booking_operation);
    RAISE EXCEPTION 'edited unassigned type';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  receipt:=public.schedule_current_move_out_inspection(termination_id,'FINAL','book',first_time,2,booking_operation);
  IF receipt IS DISTINCT FROM public.schedule_current_move_out_inspection(termination_id,'FINAL','book',first_time,2,booking_operation)
    THEN RAISE EXCEPTION 'booking replay'; END IF;
  PERFORM public.schedule_current_move_out_inspection(termination_id,'FINAL','reschedule',next_time,3,gen_random_uuid());
  PERFORM public.schedule_current_move_out_inspection(termination_id,'FINAL','cancel',NULL,4,gen_random_uuid());
  PERFORM public.schedule_current_move_out_inspection(termination_id,'FINAL','book',first_time,5,gen_random_uuid());
  BEGIN
    PERFORM public.record_assigned_inspection(termination_id,'FINAL',6,'OK');
    RAISE EXCEPTION 'future protocol accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff_auth)::text,true);
  PERFORM public.assign_move_out_inspection(termination_id,'FINAL',NULL,6);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',inspector_auth)::text,true);
  IF public.current_inspection_work(0,10)->>'total' IS DISTINCT FROM '0' THEN RAISE EXCEPTION 'removed assignment'; END IF;
  BEGIN
    PERFORM public.schedule_current_move_out_inspection(termination_id,'FINAL','book',first_time,2,booking_operation);
    RAISE EXCEPTION 'removed assignment replay';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.record_assigned_inspection(termination_id,'FINAL',7,'OK');
    RAISE EXCEPTION 'protocol without assignment';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff_auth)::text,true);
  PERFORM public.assign_move_out_inspection(termination_id,'FINAL',org_id||'-inspector',7);
  EXECUTE 'RESET ROLE';
  UPDATE public."Inspection" SET "scheduledAt"=timezone('UTC',clock_timestamp())-interval '1 hour' WHERE "terminationId"=termination_id;
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',inspector_auth)::text,true);
  receipt:=public.record_assigned_inspection(termination_id,'FINAL',8,'OK');
  IF receipt IS DISTINCT FROM public.record_assigned_inspection(termination_id,'FINAL',8,'OK')
    OR public.current_inspection_work(0,10)#>>'{items,0,protocolText}' IS DISTINCT FROM 'OK'
    THEN RAISE EXCEPTION 'protocol not saved'; END IF;
  BEGIN
    PERFORM public.record_assigned_inspection(termination_id,'FINAL',9,'Changed');
    RAISE EXCEPTION 'protocol overwritten';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff_auth)::text,true);
  IF public.current_inspection_assignments(ARRAY[termination_id])#>>'{assignments,0,protocolText}' IS DISTINCT FROM 'OK'
    THEN RAISE EXCEPTION 'missing manager protocol'; END IF;
  EXECUTE 'RESET ROLE';
  IF public.move_out_inspection_summary(org_id,termination_id)->0 ?| ARRAY['protocolText','inspectorUserId']
    THEN RAISE EXCEPTION 'internal fields in tenant summary'; END IF;
  UPDATE public."User" SET "isActive"=false WHERE id=org_id||'-inspector';
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF public.current_inspection_assignments(ARRAY[termination_id])->'inspectors' IS DISTINCT FROM '[]'::jsonb
    THEN RAISE EXCEPTION 'inactive inspector selectable'; END IF;
  EXECUTE 'RESET ROLE';
END;
$test$;
ROLLBACK;
