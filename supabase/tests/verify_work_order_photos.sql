BEGIN;

DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  other_org text := gen_random_uuid()::text;
  supplier text := gen_random_uuid()::text;
  other_supplier text := gen_random_uuid()::text;
  actor text := gen_random_uuid()::text;
  actor_auth uuid := gen_random_uuid();
  request_id text;
  order_id text;
  first_id text := gen_random_uuid()::text;
  result_id text;
  attempt integer;
BEGIN
  IF has_function_privilege('authenticated','public.register_contractor_work_order_photo(text,text,text,text,text,text,text,integer,text)','EXECUTE')
    OR has_function_privilege('anon','public.register_contractor_work_order_photo(text,text,text,text,text,text,text,integer,text)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.register_contractor_work_order_photo(text,text,text,text,text,text,text,integer,text)','EXECUTE')
  THEN RAISE EXCEPTION 'work_photo_grants_invalid'; END IF;
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  INSERT INTO public."Organization"(id,name,"legalName") VALUES(org,'Photo fixture','Photo fixture AB'),(other_org,'Foreign fixture','Foreign fixture AB');
  INSERT INTO public."Brand"("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES(org,'Photo fixture',org,'Photo fixture AB',true);
  INSERT INTO public."Supplier"(id,"organizationId",name) VALUES(supplier,org,'Photo contractor'),(other_supplier,org,'Other contractor');
  INSERT INTO auth.users(id,email) VALUES(actor_auth,actor || '@example.invalid');
  INSERT INTO public."User"(id,"authUserId","organizationId",email,"supplierId") VALUES(actor,actor_auth,org,actor || '@example.invalid',supplier);
  INSERT INTO public."UserRole"("userId","roleId") SELECT actor,id FROM public."Role" WHERE slug='contractor' AND "isSystem" AND "organizationId" IS NULL;
  request_id := public.create_maintenance_request(org,NULL,NULL,NULL,'VVS',NULL,NULL,'Photo fixture','Synthetic work','NORMAL',NULL,NULL,NULL,false,false,false,NULL)->>'id';
  order_id := public.create_work_order(org,request_id,supplier,NULL,'Photo fixture','Synthetic work','NORMAL',NULL,NULL,NULL)->>'id';
  UPDATE public."WorkOrder" SET status='IN_PROGRESS' WHERE id=order_id;
  EXECUTE 'SET LOCAL ROLE service_role';
  result_id := public.register_contractor_work_order_photo(org,actor,order_id,first_id,'BEFORE','före.png','image/png',100,repeat('a',64));
  EXECUTE 'RESET ROLE';
  IF result_id <> first_id OR NOT EXISTS (SELECT 1 FROM public."Document" WHERE id=first_id AND "workOrderId"=order_id AND "workOrderPhotoPhase"='BEFORE' AND "storageBucket"='maintenance-files'
    AND "storageKey"=org||'/work-orders/'||order_id||'/before/'||repeat('a',64)||'.png' AND "personId" IS NULL AND "maintenanceRequestId" IS NULL)
  THEN RAISE EXCEPTION 'photo_not_canonical'; END IF;
  result_id := public.register_contractor_work_order_photo(org,actor,order_id,gen_random_uuid()::text,'BEFORE','renamed.png','image/png',100,repeat('a',64));
  IF result_id <> first_id OR (SELECT count(*) FROM public."AuditEvent" WHERE "entityId"=order_id AND action='work_order_photo_added') <> 1 THEN RAISE EXCEPTION 'photo_replay_duplicated'; END IF;
  PERFORM public.register_contractor_work_order_photo(org,actor,order_id,gen_random_uuid()::text,'AFTER','after.png','image/png',100,repeat('a',64));

  FOR attempt IN 1..3 LOOP
    BEGIN
      PERFORM public.register_contractor_work_order_photo(CASE WHEN attempt=1 THEN other_org ELSE org END,
        CASE WHEN attempt=2 THEN gen_random_uuid()::text ELSE actor END,CASE WHEN attempt=3 THEN gen_random_uuid()::text ELSE order_id END,
        gen_random_uuid()::text,'BEFORE','foreign.png','image/png',100,repeat('b',64));
      RAISE EXCEPTION 'foreign_photo_accepted';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;
  UPDATE public."WorkOrder" SET "supplierId"=other_supplier WHERE id=order_id;
  BEGIN
    PERFORM public.register_contractor_work_order_photo(org,actor,order_id,gen_random_uuid()::text,'BEFORE','reassigned.png','image/png',100,repeat('b',64));
    RAISE EXCEPTION 'reassigned_order_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public."WorkOrder" SET "supplierId"=supplier WHERE id=order_id;
  UPDATE public."Supplier" SET "isActive"=false WHERE id=supplier;
  BEGIN
    PERFORM public.register_contractor_work_order_photo(org,actor,order_id,gen_random_uuid()::text,'BEFORE','inactive.png','image/png',100,repeat('b',64));
    RAISE EXCEPTION 'inactive_supplier_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public."Supplier" SET "isActive"=true WHERE id=supplier;
  FOR attempt IN 1..4 LOOP
    PERFORM public.register_contractor_work_order_photo(org,actor,order_id,gen_random_uuid()::text,'BEFORE','additional.png','image/png',100,repeat(attempt::text,64));
  END LOOP;
  BEGIN
    PERFORM public.register_contractor_work_order_photo(org,actor,order_id,gen_random_uuid()::text,'BEFORE','sixth.png','image/png',100,repeat('b',64));
    RAISE EXCEPTION 'photo_limit_bypassed';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN IF SQLERRM <> 'work_order_photo_limit' THEN RAISE; END IF; END;
  UPDATE public."WorkOrder" SET status='APPROVED' WHERE id=order_id;
  IF public.register_contractor_work_order_photo(org,actor,order_id,gen_random_uuid()::text,'BEFORE','retry.png','image/png',100,repeat('a',64)) <> first_id THEN RAISE EXCEPTION 'approved_replay_broken'; END IF;
  BEGIN
    PERFORM public.register_contractor_work_order_photo(org,actor,order_id,gen_random_uuid()::text,'AFTER','late.png','image/png',100,repeat('b',64));
    RAISE EXCEPTION 'approved_photo_edit_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN IF SQLERRM <> 'work_order_photo_not_editable' THEN RAISE; END IF; END;
  IF (SELECT count(*) FROM public."Document" WHERE "workOrderId"=order_id) <> 6 OR (SELECT count(*) FROM public."AuditEvent" WHERE "entityId"=order_id AND action='work_order_photo_added') <> 6 THEN RAISE EXCEPTION 'rejected_photo_changed_state'; END IF;
  BEGIN
    UPDATE public."Document" SET "storageBucket"=NULL WHERE id=first_id;
    RAISE EXCEPTION 'photo_bucket_missing_accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
END;
$test$;
ROLLBACK;
