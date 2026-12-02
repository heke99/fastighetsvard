BEGIN;

DO $test$
DECLARE
  v_org text := gen_random_uuid()::text;
  v_foreign text := gen_random_uuid()::text;
  v_actor uuid := gen_random_uuid();
  v_reader uuid := gen_random_uuid();
  v_case text := gen_random_uuid()::text;
  v_foreign_case text := gen_random_uuid()::text;
  v_operation uuid := gen_random_uuid();
  v_receipt jsonb;
BEGIN
  INSERT INTO public."Organization"(id,name,"legalName") VALUES(v_org,'Synthetic','Synthetic AB'),(v_foreign,'Foreign','Foreign AB');
  INSERT INTO public."Brand"("organizationId",name,slug,"legalDisplayName","isPrimary")
    VALUES(v_org,'Synthetic',v_org,'Synthetic AB',true),(v_foreign,'Foreign',v_foreign,'Foreign AB',true);
  INSERT INTO auth.users(id,email) VALUES(v_actor,v_org||'@example.invalid'),(v_reader,v_org||'-read@example.invalid');
  INSERT INTO public."User"(id,"authUserId","organizationId",email,"isActive")
    VALUES(v_org||'-actor',v_actor,v_org,v_org||'@example.invalid',true),(v_org||'-reader',v_reader,v_org,v_org||'-read@example.invalid',true);
  INSERT INTO public."Role"(id,"organizationId",name,slug) VALUES(v_org||'-role',v_org,'Sender','sender');
  INSERT INTO public."RolePermission"("roleId",permission) VALUES(v_org||'-role','maintenance:update');
  INSERT INTO public."UserRole"("userId","roleId") VALUES(v_org||'-actor',v_org||'-role');
  INSERT INTO public."MaintenanceRequest"(id,"organizationId","requestNumber",category,title,description) VALUES
    (v_case,v_org,1,'Övrigt','Test','Synthetic case'),(v_foreign_case,v_foreign,1,'Övrigt','Test','Synthetic foreign case');
  INSERT INTO public."PublicIntake"("organizationId","brandId","operationId",kind,"requestHash","maintenanceRequestId",name,email,phone,address,city,"requestedMasterKey")
    SELECT "organizationId", id, gen_random_uuid(), 'maintenance', repeat('a',64),
      CASE WHEN "organizationId"=v_org THEN v_case ELSE v_foreign_case END,
      'Test Person','guest@example.invalid','0701234567','Okänd','Vadstena',false
    FROM public."Brand" WHERE slug IN (v_org,v_foreign);
  INSERT INTO public."MaintenanceComment"("requestId","authorUserId","authorName",body,"isInternal")
    VALUES (v_case,v_org||'-actor','Synthetic','Confidential internal note',true);

  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_reader)::text,true);
  BEGIN
    PERFORM public.queue_guest_maintenance_reply(v_case,'Denied reply',gen_random_uuid());
    RAISE EXCEPTION 'guest_reply_nonstaff_allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_actor)::text,true);
  BEGIN
    PERFORM public.queue_guest_maintenance_reply(v_foreign_case,'Foreign reply',gen_random_uuid());
    RAISE EXCEPTION 'guest_reply_foreign_allowed';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;
  v_receipt := public.queue_guest_maintenance_reply(v_case,'  Synthetic guest reply  ',v_operation);
  IF v_receipt->>'queued' IS DISTINCT FROM 'true'
    OR public.queue_guest_maintenance_reply(v_case,'Synthetic guest reply',v_operation) IS DISTINCT FROM v_receipt THEN
    RAISE EXCEPTION 'guest_reply_receipt_not_replayed';
  END IF;
  BEGIN
    PERFORM public.queue_guest_maintenance_reply(v_case,'Changed body',v_operation);
    RAISE EXCEPTION 'guest_reply_changed_replay_allowed';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  EXECUTE 'RESET ROLE';

  IF (SELECT count(*) FROM public."MaintenanceComment" WHERE "requestId"=v_case AND NOT "isInternal") <> 1
    OR NOT EXISTS(SELECT 1 FROM public."MaintenanceComment" WHERE id=v_receipt->>'id' AND body='Synthetic guest reply' AND NOT "isInternal")
    OR (SELECT count(*) FROM public."OutboxEvent" WHERE "organizationId"=v_org AND "eventType"='maintenance.mail.guest_reply') <> 1
    OR NOT EXISTS(SELECT 1 FROM public."OutboxEvent" WHERE "aggregateId"=v_receipt->>'id'
      AND recipient='guest@example.invalid' AND "eventType"='maintenance.mail.guest_reply' AND status='PENDING') THEN
    RAISE EXCEPTION 'guest_reply_transactional_state_invalid';
  END IF;
  UPDATE public."OutboxEvent" SET "nextAttemptAt" = timestamp '1901-01-01'
    WHERE "eventType"='maintenance.mail.guest_reply' AND "aggregateId"=v_receipt->>'id';
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  EXECUTE 'SET LOCAL ROLE service_role';
  IF EXISTS (SELECT 1 FROM public.claim_maintenance_mail('old-worker',10) WHERE "aggregateId"=v_receipt->>'id') THEN
    RAISE EXCEPTION 'old_worker_claimed_unsupported_mail';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.claim_maintenance_mail('new-worker',10,true) WHERE "aggregateId"=v_receipt->>'id') THEN
    RAISE EXCEPTION 'new_worker_did_not_claim_guest_mail';
  END IF;
  EXECUTE 'RESET ROLE';

  IF has_function_privilege('anon','public.queue_guest_maintenance_reply(text,text,uuid)','EXECUTE')
    OR has_function_privilege('service_role','public.queue_guest_maintenance_reply(text,text,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'guest_reply_role_leak';
  END IF;
END
$test$;

ROLLBACK;
