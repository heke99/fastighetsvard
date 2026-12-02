BEGIN;
DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  actor_auth uuid := gen_random_uuid();
  denied_auth uuid := gen_random_uuid();
  request_id text := gen_random_uuid()::text;
  first_op uuid := gen_random_uuid();
  first_order jsonb;
  replacement jsonb;
BEGIN
  INSERT INTO public."Organization" (id,name,"legalName") VALUES(org,'Synthetic','Synthetic AB');
  INSERT INTO auth.users (id,email) VALUES(actor_auth,org||'-writer@example.test'),(denied_auth,org||'-reader@example.test');
  INSERT INTO public."User" (id,"organizationId","authUserId",email,"isActive","emailVerifiedAt") VALUES
    (org||'-writer',org,actor_auth,org||'-writer@example.test',true,now()),
    (org||'-reader',org,denied_auth,org||'-reader@example.test',true,now());
  INSERT INTO public."Role" (id,"organizationId",name,slug) VALUES(org||'-role',org,'Writer',org||'-role');
  INSERT INTO public."RolePermission" ("roleId",permission) VALUES(org||'-role','workorders:create');
  INSERT INTO public."UserRole" ("userId","roleId") VALUES(org||'-writer',org||'-role');
  INSERT INTO public."MaintenanceRequest" (id,"organizationId","requestNumber",title,description,category)
    VALUES(request_id,org,1,'Synthetic','Fixture','OTHER');

  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',denied_auth)::text,true);
  BEGIN
    PERFORM public.create_current_maintenance_work_order(request_id,NULL,'Order','Synthetic','NORMAL',NULL,NULL,first_op);
    RAISE EXCEPTION 'unprivileged_create_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',actor_auth)::text,true);
  first_order := public.create_current_maintenance_work_order(request_id,NULL,'Order','Synthetic','NORMAL',NULL,NULL,first_op);
  IF public.create_current_maintenance_work_order(request_id,NULL,'Order','Synthetic','NORMAL',NULL,NULL,first_op)
    IS DISTINCT FROM (first_order || '{"replayed":true}'::jsonb) THEN RAISE EXCEPTION 'lost_response_replay_failed'; END IF;
  BEGIN
    PERFORM public.create_current_maintenance_work_order(request_id,NULL,'Order','Changed','NORMAL',NULL,NULL,first_op);
    RAISE EXCEPTION 'operation_key_reuse_accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    PERFORM public.create_current_maintenance_work_order(request_id,NULL,'Order','Synthetic','NORMAL',NULL,NULL,gen_random_uuid());
    RAISE EXCEPTION 'second_active_order_accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'maintenance_work_order_exists' THEN RAISE; END IF;
  END;
  EXECUTE 'RESET ROLE';
  UPDATE public."WorkOrder" SET status='CANCELLED' WHERE id=first_order->>'id';

  EXECUTE 'SET LOCAL ROLE authenticated';
  IF public.create_current_maintenance_work_order(request_id,NULL,'Order','Synthetic','NORMAL',NULL,NULL,first_op)
    IS DISTINCT FROM (first_order || '{"replayed":true}'::jsonb) THEN RAISE EXCEPTION 'replay_after_cancel_failed'; END IF;
  replacement := public.create_current_maintenance_work_order(request_id,NULL,'Order','Synthetic','NORMAL',NULL,NULL,gen_random_uuid());
  EXECUTE 'RESET ROLE';
  IF replacement->>'id' = first_order->>'id' OR (SELECT count(*) FROM public."WorkOrder" WHERE "requestId"=request_id) <> 2
  OR (SELECT status FROM public."MaintenanceRequest" WHERE id=request_id) <> 'ASSIGNED' THEN
    RAISE EXCEPTION 'replacement_order_missing';
  END IF;
END;
$test$;
ROLLBACK;
