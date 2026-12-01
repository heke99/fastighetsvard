BEGIN;
DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  request_id text := gen_random_uuid()::text;
  person_id text := gen_random_uuid()::text;
  order_id text := gen_random_uuid()::text;
  status_event text;
BEGIN
  INSERT INTO public."Organization"(id,name,"legalName") VALUES(org,'Synthetic queue test','Synthetic queue test AB');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary")
    VALUES(org,'Queue fixture',org,'Synthetic queue test AB',true);
  INSERT INTO public."Person"(id,"organizationId","firstName","lastName",email)
    VALUES(person_id,org,'Synthetic','Recipient',org||'@example.test');
  INSERT INTO public."MaintenanceRequest"(id,"organizationId","requestNumber","personId",title,description,category,status)
    VALUES(request_id,org,1,person_id,'Synthetic','Queue fixture','OTHER','IN_PROGRESS');
  INSERT INTO public."WorkOrder"(id,"organizationId","orderNumber","requestId",title,description,status)
    VALUES(order_id,org,1,request_id,'Work fixture','Synthetic','IN_PROGRESS');
  INSERT INTO public."WebhookSubscription"(id,"organizationId",url,secret,events)
    VALUES(org,org,'https://example.test/webhooks','synthetic',
      ARRAY['maintenance_request.status_changed','maintenance_request.completed','work_order.status_changed']);

  EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  BEGIN
    PERFORM public.change_work_order_status(org,order_id,'IN_PROGRESS','DONE',NULL,NULL,2,NULL,NULL,NULL,NULL,NULL,false,true);
    RAISE division_by_zero;
  EXCEPTION WHEN division_by_zero THEN NULL; END;
  EXECUTE 'RESET ROLE';
  IF EXISTS(SELECT 1 FROM public."WebhookDelivery" WHERE "organizationId"=org)
    OR EXISTS(SELECT 1 FROM public."OutboxEvent" WHERE "organizationId"=org AND "eventType"='maintenance.mail.status')
    OR (SELECT status FROM public."WorkOrder" WHERE id=order_id) <> 'IN_PROGRESS' THEN
    RAISE EXCEPTION 'rollback_left_notification_intents';
  END IF;

  EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM public.change_work_order_status(org,order_id,'IN_PROGRESS','DONE',NULL,NULL,2,NULL,NULL,NULL,NULL,NULL,false,true);
  BEGIN
    PERFORM public.change_work_order_status(org,order_id,'IN_PROGRESS','DONE',NULL,NULL,2,NULL,NULL,NULL,NULL,NULL,false,true);
    RAISE EXCEPTION 'status_replay_incorrectly_changed_order';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'optimistic_lock_conflict' THEN RAISE; END IF;
  END;
  EXECUTE 'RESET ROLE';
  SELECT id INTO STRICT status_event FROM public."MaintenanceStatusEvent" WHERE "requestId"=request_id AND "toStatus"='DONE';
  IF NOT EXISTS(SELECT 1 FROM public."OutboxEvent" WHERE "organizationId"=org AND status='PENDING'
      AND "idempotencyKey"='maintenance/mail/status/'||status_event AND payload->>'status'='DONE')
    OR (SELECT count(*) FROM public."WebhookDelivery" WHERE "organizationId"=org AND status='PENDING') <> 3 THEN
    RAISE EXCEPTION 'missing_or_duplicate_transactional_intents';
  END IF;

  EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM set_config('faddebo.transactional_maintenance_status','off',true);
  PERFORM public.change_maintenance_status(org,request_id,'DONE','CLOSED',NULL,NULL);
  EXECUTE 'RESET ROLE';
  IF (SELECT count(*) FROM public."OutboxEvent" WHERE "organizationId"=org AND "eventType"='maintenance.mail.status') <> 1
    OR (SELECT count(*) FROM public."WebhookDelivery" WHERE "organizationId"=org) <> 3 THEN
    RAISE EXCEPTION 'legacy_rollout_enqueued_duplicate_mail';
  END IF;
END;
$test$;
ROLLBACK;
