BEGIN;

DO $fixture$
DECLARE
  prefix text := gen_random_uuid()::text;
  staff_auth uuid := gen_random_uuid();
  reader_auth uuid := gen_random_uuid();
  tenant_auth uuid := gen_random_uuid();
  foreign_auth uuid := gen_random_uuid();
  today date := (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date;
BEGIN
  INSERT INTO public."Organization"(id,name,"legalName") VALUES
    (prefix,'Communication fixture','Communication Fixture AB'), (prefix||'-foreign','Foreign fixture','Foreign Fixture AB');
  INSERT INTO public."Brand"("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES
    (prefix,'Fixture',prefix,'Communication Fixture AB',true),
    (prefix||'-foreign','Foreign fixture',prefix||'-foreign','Foreign Fixture AB',true);
  INSERT INTO public."Person"(id,"organizationId","firstName","lastName","optionalNotificationsEnabled","protectedIdentity") VALUES
    (prefix||'-staff',prefix,'Staff','Fixture',true,false),
    (prefix||'-a',prefix,'Current','Tenant',true,false),
    (prefix||'-b',prefix,'Optional','Declined',false,false),
    (prefix||'-c',prefix,'Secret','Identity',true,true),
    (prefix||'-future',prefix,'Future','Tenant',true,false),
    (prefix||'-former',prefix,'Former','Tenant',true,false),
    (prefix||'-guarantor',prefix,'Guarantor','Fixture',true,false),
    (prefix||'-terminated',prefix,'Moved','Out',true,false),
    (prefix||'-foreign-person',prefix||'-foreign','Foreign','Tenant',true,false);
  UPDATE public."Person" SET email=prefix||'-tenant@example.invalid' WHERE id=prefix||'-a';
  INSERT INTO auth.users(id,email) VALUES
    (staff_auth,prefix||'-staff@example.invalid'),(reader_auth,prefix||'-reader@example.invalid'),
    (tenant_auth,prefix||'-tenant@example.invalid'),(foreign_auth,prefix||'-foreign@example.invalid');
  INSERT INTO public."User"(id,"authUserId","organizationId","personId",email,"isActive","emailVerifiedAt") VALUES
    (prefix||'-staff-user',staff_auth,prefix,prefix||'-staff',prefix||'-staff@example.invalid',true,CURRENT_TIMESTAMP),
    (prefix||'-reader-user',reader_auth,prefix,NULL,prefix||'-reader@example.invalid',true,CURRENT_TIMESTAMP),
    (prefix||'-tenant-user',tenant_auth,prefix,prefix||'-a',prefix||'-tenant@example.invalid',true,CURRENT_TIMESTAMP),
    (prefix||'-foreign-user',foreign_auth,prefix||'-foreign',NULL,prefix||'-foreign@example.invalid',true,CURRENT_TIMESTAMP);
  INSERT INTO public."Role"(id,"organizationId",name,slug,"isSystem") VALUES
    (prefix||'-sender-role',prefix,'Sender fixture',prefix||'-sender',false),
    (prefix||'-reader-role',prefix,'Reader fixture',prefix||'-reader',false),
    (prefix||'-foreign-role',prefix||'-foreign','Foreign fixture',prefix||'-foreign',false);
  INSERT INTO public."RolePermission"("roleId",permission) VALUES
    (prefix||'-sender-role','messages:read'),(prefix||'-sender-role','messages:create'),(prefix||'-sender-role','persons:read'),
    (prefix||'-reader-role','messages:read'),
    (prefix||'-foreign-role','messages:read'),(prefix||'-foreign-role','messages:create');
  INSERT INTO public."UserRole"("userId","roleId") VALUES
    (prefix||'-staff-user',prefix||'-sender-role'),(prefix||'-reader-user',prefix||'-reader-role'),(prefix||'-foreign-user',prefix||'-foreign-role');
  INSERT INTO public."Property"(id,"organizationId",name,address,city) VALUES
    (prefix||'-property',prefix,'Current building','Testgatan 1','Teststad'),
    (prefix||'-empty',prefix,'Empty building','Testgatan 9','Teststad'),
    (prefix||'-foreign-property',prefix||'-foreign','Foreign building','Testgatan 2','Teststad');
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,address,city)
    SELECT prefix||'-unit-'||number,prefix,prefix||'-property',number::text,'APARTMENT','Testgatan 1','Teststad' FROM generate_series(1,5) number;
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,address,city)
    VALUES(prefix||'-foreign-unit',prefix||'-foreign',prefix||'-foreign-property','1','APARTMENT','Testgatan 2','Teststad');
  INSERT INTO public."Contract"(id,"organizationId","unitId","contractNumber",status,"startDate","endDate",rent) VALUES
    (prefix||'-contract-1',prefix,prefix||'-unit-1','1','ACTIVE',today-100,NULL,1000),
    (prefix||'-contract-2',prefix,prefix||'-unit-2','2','ACTIVE',today-100,NULL,1000),
    (prefix||'-contract-3',prefix,prefix||'-unit-3','3','ACTIVE',today+1,NULL,1000),
    (prefix||'-contract-4',prefix,prefix||'-unit-4','4','ACTIVE',today-100,today-1,1000),
    (prefix||'-contract-5',prefix,prefix||'-unit-5','5','ACTIVE',today-100,NULL,1000),
    (prefix||'-foreign-contract',prefix||'-foreign',prefix||'-foreign-unit','1','ACTIVE',today-100,NULL,1000);
  INSERT INTO public."ContractParty"("contractId","personId",role) VALUES
    (prefix||'-contract-1',prefix||'-a','TENANT'),(prefix||'-contract-1',prefix||'-b','CO_TENANT'),
    (prefix||'-contract-1',prefix||'-c','CO_TENANT'),(prefix||'-contract-1',prefix||'-guarantor','GUARANTOR'),
    (prefix||'-contract-2',prefix||'-a','TENANT'),
    (prefix||'-contract-3',prefix||'-future','TENANT'),(prefix||'-contract-4',prefix||'-former','TENANT'),
    (prefix||'-contract-5',prefix||'-terminated','TENANT'),(prefix||'-foreign-contract',prefix||'-foreign-person','TENANT');
  INSERT INTO public."Termination"("organizationId","contractId","requestedByPersonId","desiredMoveOutDate","earliestEndDate","effectiveEndDate",status)
    VALUES(prefix,prefix||'-contract-5',prefix||'-terminated',today-1,today-1,today-1,'CONFIRMED');
  PERFORM set_config('ux.message_fixture',prefix,true);
  PERFORM set_config('ux.message_staff_auth',staff_auth::text,true);
  PERFORM set_config('ux.message_reader_auth',reader_auth::text,true);
  PERFORM set_config('ux.message_tenant_auth',tenant_auth::text,true);
  PERFORM set_config('ux.message_foreign_auth',foreign_auth::text,true);
END;
$fixture$;

DO $roles$
DECLARE prefix text := current_setting('ux.message_fixture'); system_role record; ordinary boolean; actor text := prefix||'-reader-user'; n int := 0;
BEGIN
  DELETE FROM public."UserRole" WHERE "userId"=actor;
  FOR system_role IN SELECT id,slug FROM public."Role" WHERE "organizationId" IS NULL AND "isSystem"
    AND slug IN ('superadmin','org-admin','property-manager','caretaker','leasing-agent','sales-manager','customer-service',
      'property-owner','finance','facility-worker','contractor','inspector','report-viewer') LOOP
    n := n+1;
    ordinary := system_role.slug IN ('superadmin','org-admin','property-manager','caretaker','leasing-agent','sales-manager','customer-service');
    INSERT INTO public."UserRole"("userId","roleId") VALUES(actor,system_role.id);
    IF public.staff_dispatch_allowed(prefix,actor,false) IS DISTINCT FROM ordinary
      OR public.staff_dispatch_allowed(prefix,actor,true) IS DISTINCT FROM (system_role.slug='superadmin')
      OR public.staff_dispatch_allowed(prefix||'-foreign',actor,false)
    THEN RAISE EXCEPTION 'unexpected_role %',system_role.slug; END IF;
    DELETE FROM public."UserRole" WHERE "userId"=actor;
    INSERT INTO public."UserRole"("userId","roleId","propertyId") VALUES(actor,system_role.id,prefix||'-property');
    IF public.staff_dispatch_allowed(prefix,actor,false) OR public.staff_dispatch_allowed(prefix,actor,true)
    THEN RAISE EXCEPTION 'scoped_role_granted_global %',system_role.slug; END IF;
    DELETE FROM public."UserRole" WHERE "userId"=actor;
  END LOOP;
  IF n<>13 THEN RAISE EXCEPTION 'missing_standard_role %',n; END IF;
  INSERT INTO public."UserRole"("userId","roleId") VALUES(actor,prefix||'-reader-role');
END;
$roles$;

DO $operational$
DECLARE prefix text := current_setting('ux.message_fixture'); notice jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('ux.message_staff_auth'))::text,true);
  INSERT INTO public."RolePermission"("roleId",permission) VALUES(prefix||'-sender-role','messages:*');
  INSERT INTO public."RolePermission"("roleId",permission) VALUES(prefix||'-reader-role','messages:operational');
  INSERT INTO public."UserRole"("userId","roleId","propertyId") VALUES(prefix||'-staff-user',prefix||'-reader-role',prefix||'-empty');
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    PERFORM public.preview_current_staff_message(prefix||'-property',true);
    RAISE EXCEPTION 'legacy_operational_preview_without_grant';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.preview_current_staff_message(prefix||'-property',true,1,NULL);
    RAISE EXCEPTION 'operational_recipient_preview_without_grant';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.preview_current_staff_message(prefix||'-property',true,1,NULL,'Important','Synthetic');
    RAISE EXCEPTION 'operational_preview_without_grant';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'RESET ROLE';
  INSERT INTO public."RolePermission"("roleId",permission) VALUES(prefix||'-sender-role','messages:operational');
  notice := public.preview_current_staff_message(prefix||'-property',true,1,NULL,'Important','Synthetic');
  DELETE FROM public."RolePermission" WHERE "roleId"=prefix||'-sender-role' AND permission='messages:operational';
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    PERFORM public.send_current_staff_message(prefix||'-property','Important','Synthetic',true,notice->>'snapshot',gen_random_uuid()::text);
    RAISE EXCEPTION 'revoked_operational_grant_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'RESET ROLE';
  DELETE FROM public."RolePermission" WHERE "roleId"=prefix||'-sender-role' AND permission='messages:*';
  INSERT INTO public."RolePermission"("roleId",permission) VALUES(prefix||'-sender-role','messages:operational');
END;
$operational$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('ux.message_staff_auth'))::text,true);
DO $preview_and_send$
DECLARE
  prefix text := current_setting('ux.message_fixture');
  preview jsonb;
  important jsonb;
  first_receipt jsonb;
  replay jsonb;
  operation_id text := gen_random_uuid()::text;
BEGIN
  preview := public.preview_current_staff_message(prefix||'-property',false,1,NULL,'Fixture subject','Fixture body');
  IF preview->>'reachableCount' IS DISTINCT FROM '1' OR preview->>'emailCount' IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'incorrect_staff_review_reach'; END IF;
  IF (preview->>'recipientCount')::integer <> 2 OR (preview->>'excludedByPreference')::integer <> 1 THEN
    RAISE EXCEPTION 'optional_audience_incorrect'; END IF;
  IF preview::text LIKE '%Secret%' OR preview::text LIKE '%Identity%' OR preview::text LIKE '%personId%'
    OR preview::text NOT LIKE '%Skyddad mottagare%' OR preview::text LIKE '%Future%' OR preview::text LIKE '%Former%'
    OR preview::text LIKE '%Guarantor%' OR preview::text LIKE '%Moved%' OR preview::text LIKE '%Foreign%' THEN
    RAISE EXCEPTION 'preview_disclosed_ineligible_or_protected_recipient'; END IF;
  important := public.preview_current_staff_message(prefix||'-property',true);
  IF (important->>'recipientCount')::integer <> 3 OR (important->>'excludedByPreference')::integer <> 0 THEN
    RAISE EXCEPTION 'important_audience_incorrect'; END IF;
  BEGIN
    PERFORM public.send_current_staff_message(prefix||'-property','Fixture subject','Changed body',false,preview->>'snapshot',gen_random_uuid()::text);
    RAISE EXCEPTION 'unreviewed_body_sent';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  first_receipt := public.send_current_staff_message(prefix||'-property','Fixture subject','Fixture body',false,preview->>'snapshot',operation_id);
  replay := public.send_current_staff_message(prefix||'-property','Fixture subject','Fixture body',false,preview->>'snapshot',operation_id);
  IF first_receipt IS DISTINCT FROM replay OR (first_receipt->>'recipientCount')::integer <> 2 THEN RAISE EXCEPTION 'idempotent_receipt_failed'; END IF;
  IF (SELECT count(*) FROM public."Message" WHERE "staffMessageBatchId"=first_receipt->>'batchId') <> 2 THEN RAISE EXCEPTION 'duplicate_or_missing_messages'; END IF;
  IF EXISTS(SELECT 1 FROM public."Message" WHERE "staffMessageBatchId"=first_receipt->>'batchId'
    AND ("relatedEntityType" IS DISTINCT FROM 'property' OR "relatedEntityId" IS DISTINCT FROM prefix||'-property' OR "isImportant")) THEN
    RAISE EXCEPTION 'message_context_incorrect'; END IF;
  BEGIN
    PERFORM public.send_current_staff_message(prefix||'-property','Changed subject','Fixture body',false,preview->>'snapshot',operation_id);
    RAISE EXCEPTION 'changed_replay_accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    PERFORM public.preview_current_staff_message(prefix||'-foreign-property',false);
    RAISE EXCEPTION 'foreign_property_preview_accepted';
  EXCEPTION WHEN no_data_found THEN NULL; END;
  BEGIN
    PERFORM public.send_current_staff_message(prefix||'-foreign-property','Foreign','Forbidden',false,preview->>'snapshot',gen_random_uuid()::text);
    RAISE EXCEPTION 'foreign_property_send_accepted';
  EXCEPTION WHEN no_data_found THEN NULL; END;
  BEGIN
    PERFORM public.send_current_staff_message(prefix||'-empty','Empty','Nothing',false,
      public.preview_current_staff_message(prefix||'-empty',false,1,NULL,'Empty','Nothing')->>'snapshot',gen_random_uuid()::text);
    RAISE EXCEPTION 'empty_audience_accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM set_config('ux.message_optional_snapshot',preview->>'snapshot',true);
  PERFORM set_config('ux.message_batch',first_receipt->>'batchId',true);
END;
$preview_and_send$;
RESET ROLE;

DO $queued_recipient$
DECLARE prefix text := current_setting('ux.message_fixture'); job_id text; address text := prefix||'-tenant@example.invalid';
BEGIN
  SELECT j.id INTO job_id FROM public."OutboxEvent" j
  JOIN public."Message" m ON m.id=j."aggregateId"
  WHERE m."staffMessageBatchId"=current_setting('ux.message_batch') AND m."recipientPersonId"=prefix||'-a'
    AND j."eventType"='portal.mail.message';
  EXECUTE 'SET LOCAL ROLE service_role';
  IF NOT public.staff_mail_is_current(prefix,job_id,prefix||'-a',address)
    OR public.staff_mail_is_current(prefix,job_id,prefix||'-a','changed@example.invalid')
    OR public.staff_mail_is_current(prefix,job_id,prefix||'-b',address)
    OR public.staff_mail_is_current(prefix||'-foreign',job_id,prefix||'-a',address)
    THEN RAISE EXCEPTION 'incorrect_queued_mail_recipient'; END IF;
  EXECUTE 'RESET ROLE';
  DELETE FROM public."RolePermission" WHERE "roleId"=prefix||'-sender-role' AND permission='messages:create';
  IF public.staff_mail_is_current(prefix,job_id,prefix||'-a',address) THEN RAISE EXCEPTION 'revoked_message_sender'; END IF;
  INSERT INTO public."RolePermission"("roleId",permission) VALUES(prefix||'-sender-role','messages:create');
  UPDATE public."Person" SET "protectedIdentity"=true WHERE id=prefix||'-a';
  IF public.staff_mail_is_current(prefix,job_id,prefix||'-a',address) THEN RAISE EXCEPTION 'newly_protected_recipient'; END IF;
  IF public.preview_current_staff_message(prefix||'-property',false,1,NULL,'Protected','Test')->>'emailCount'
    IS DISTINCT FROM '0' THEN RAISE EXCEPTION 'protected_mail_preview'; END IF;
  UPDATE public."Person" SET "protectedIdentity"=false WHERE id=prefix||'-a';
  UPDATE public."Contract" SET "endDate"=current_date-2 WHERE id IN (prefix||'-contract-1',prefix||'-contract-2');
  IF public.staff_mail_is_current(prefix,job_id,prefix||'-a',address) THEN RAISE EXCEPTION 'recipient_moved_out'; END IF;
  UPDATE public."Contract" SET "endDate"=NULL WHERE id IN (prefix||'-contract-1',prefix||'-contract-2');
END;
$queued_recipient$;

DO $storage_and_change$
DECLARE prefix text := current_setting('ux.message_fixture'); batch_id text := current_setting('ux.message_batch');
BEGIN
  IF (SELECT count(*) FROM public."AuditEvent" WHERE "entityId"=batch_id AND action='staff_message_sent') <> 1 THEN RAISE EXCEPTION 'audit_not_exactly_once'; END IF;
  IF (SELECT count(*) FROM public."OutboxEvent" WHERE "aggregateId"=batch_id AND "eventType"='staff_message.in_app_delivered'
    AND status='COMPLETED' AND NOT "webhookEligible" AND recipient IS NULL) <> 1 THEN RAISE EXCEPTION 'in_app_outbox_receipt_incorrect'; END IF;
  UPDATE public."Person" SET "optionalNotificationsEnabled"=false WHERE id=prefix||'-a';
END;
$storage_and_change$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('ux.message_staff_auth'))::text,true);
DO $stale_and_important$
DECLARE prefix text := current_setting('ux.message_fixture'); preview jsonb; receipt jsonb; before_count integer;
BEGIN
  SELECT count(*) INTO before_count FROM public."Message" WHERE "organizationId"=prefix;
  BEGIN
    PERFORM public.send_current_staff_message(prefix||'-property','Fixture subject','Fixture body',false,current_setting('ux.message_optional_snapshot'),gen_random_uuid()::text);
    RAISE EXCEPTION 'stale_audience_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  IF (SELECT count(*) FROM public."Message" WHERE "organizationId"=prefix) <> before_count THEN RAISE EXCEPTION 'stale_send_partially_committed'; END IF;
  preview := public.preview_current_staff_message(prefix||'-property',true,1,NULL,'Important fixture','Service notice');
  receipt := public.send_current_staff_message(prefix||'-property','Important fixture','Service notice',true,preview->>'snapshot',gen_random_uuid()::text);
  IF (receipt->>'recipientCount')::integer <> 3 OR (SELECT count(*) FROM public."Message" WHERE "staffMessageBatchId"=receipt->>'batchId' AND "isImportant")<>3 THEN RAISE EXCEPTION 'important_messages_incorrect'; END IF;
END;
$stale_and_important$;

SELECT set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('ux.message_reader_auth'))::text,true);
DO $read_only$
DECLARE prefix text := current_setting('ux.message_fixture'); history jsonb;
BEGIN
  history := public.current_staff_message_history(0,10);
  IF (history->>'total')::integer <> 2 THEN RAISE EXCEPTION 'history_read_failed'; END IF;
  BEGIN PERFORM public.preview_current_staff_message(prefix||'-property',false); RAISE EXCEPTION 'read_only_preview_accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.send_current_staff_message(prefix||'-property','Forbidden','Forbidden',false,repeat('a',64),gen_random_uuid()::text); RAISE EXCEPTION 'read_only_send_accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END;
$read_only$;

SELECT set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('ux.message_foreign_auth'))::text,true);
DO $foreign_history$
BEGIN
  IF (public.current_staff_message_history(0,10)->>'total')::integer <> 0
    OR EXISTS(SELECT 1 FROM public."StaffMessageBatch") THEN RAISE EXCEPTION 'foreign_history_disclosure'; END IF;
END;
$foreign_history$;

SELECT set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('ux.message_tenant_auth'))::text,true);
DO $recipient$
DECLARE prefix text := current_setting('ux.message_fixture');
BEGIN
  IF (SELECT count(*) FROM public."Message" WHERE "staffMessageBatchId" IS NOT NULL) <> 2 THEN RAISE EXCEPTION 'recipient_inbox_scope_failed'; END IF;
  IF EXISTS(SELECT 1 FROM public."StaffMessageBatch") THEN RAISE EXCEPTION 'recipient_sees_batch_history'; END IF;
  UPDATE public."Message" SET "readAt"=CURRENT_TIMESTAMP WHERE "staffMessageBatchId"=current_setting('ux.message_batch');
  BEGIN PERFORM public.current_staff_message_history(0,10); RAISE EXCEPTION 'tenant_history_accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN UPDATE public."Message" SET body='Tampered'; RAISE EXCEPTION 'recipient_message_edit_accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END;
$recipient$;

SELECT set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('ux.message_staff_auth'))::text,true);
DO $history_receipt$
DECLARE item jsonb;
BEGIN
  SELECT value INTO item FROM jsonb_array_elements(public.current_staff_message_history(0,10)->'items')
    WHERE value->>'id'=current_setting('ux.message_batch');
  IF (item->>'storedCount')::integer <> 2 OR (item->>'readCount')::integer <> 1
    OR item->>'reachableCount' IS DISTINCT FROM '1' OR item->>'manualFollowUpCount' IS DISTINCT FROM '0' THEN
    RAISE EXCEPTION 'delivery_read_status_incorrect'; END IF;
  SELECT value INTO item FROM jsonb_array_elements(public.current_staff_message_history(0,10)->'items')
    WHERE value->>'isImportant' = 'true';
  IF item->>'storedCount' IS DISTINCT FROM '3' OR item->>'readCount' IS DISTINCT FROM '0'
    OR item->>'reachableCount' IS DISTINCT FROM '1' OR item->>'manualFollowUpCount' IS DISTINCT FROM '2' THEN
    RAISE EXCEPTION 'important_follow_up_incorrect'; END IF;
END;
$history_receipt$;
RESET ROLE;

DO $historical_reach$
DECLARE prefix text := current_setting('ux.message_fixture'); item jsonb; preview jsonb;
BEGIN
  preview := public.preview_current_staff_message(prefix||'-property',true,1,NULL,'Account','Changed');
  UPDATE public."User" SET "isActive"=false WHERE id=prefix||'-tenant-user';
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT value INTO item FROM jsonb_array_elements(public.current_staff_message_history(0,10)->'items')
    WHERE value->>'id'=current_setting('ux.message_batch');
  IF item->>'reachableCount' IS DISTINCT FROM '0' OR item->>'reachableAtSend' IS DISTINCT FROM '1'
    OR item->>'emailAtSend' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'historical_reach_rewritten'; END IF;
  BEGIN
    PERFORM public.send_current_staff_message(prefix||'-property','Account','Changed',true,preview->>'snapshot',gen_random_uuid()::text);
    RAISE EXCEPTION 'account_activation_change_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  EXECUTE 'RESET ROLE';
  UPDATE public."User" SET "isActive"=true WHERE id=prefix||'-tenant-user';
END;
$historical_reach$;

DO $audience_pages$
DECLARE
  prefix text := current_setting('ux.message_fixture');
  first_page jsonb;
  second_page jsonb;
  receipt jsonb;
BEGIN
  INSERT INTO public."Person"(id,"organizationId","firstName","lastName","optionalNotificationsEnabled")
    SELECT prefix||'-page-'||n, prefix, 'Z synthetic '||lpad(n::text,2,'0'), 'Tenant', true FROM generate_series(1,53) n;
  INSERT INTO public."ContractParty"("contractId","personId",role)
    SELECT prefix||'-contract-1', prefix||'-page-'||n, 'CO_TENANT' FROM generate_series(1,53) n;

  EXECUTE 'SET LOCAL ROLE authenticated';
  first_page := public.preview_current_staff_message(prefix||'-property', false, 1,NULL,'Pagination','Synthetic');
  second_page := public.preview_current_staff_message(prefix||'-property', false, 2,NULL,'Pagination','Synthetic');
  IF first_page->>'recipientCount' IS DISTINCT FROM '54'
    OR jsonb_array_length(first_page->'recipients') <> 50
    OR jsonb_array_length(second_page->'recipients') <> 4
    OR first_page->>'reachableCount' IS DISTINCT FROM '0'
    OR second_page->>'reachableCount' IS DISTINCT FROM '0'
    OR first_page->>'snapshot' IS DISTINCT FROM second_page->>'snapshot'
    OR first_page->>'snapshot' IS DISTINCT FROM public.preview_current_staff_message(prefix||'-property', false, 1,NULL,'Pagination','Synthetic')->>'snapshot'
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(first_page->'recipients') a
      JOIN jsonb_array_elements(second_page->'recipients') b ON b.value->>'name' = a.value->>'name') THEN
    RAISE EXCEPTION 'invalid_recipient_pages: %', second_page;
  END IF;
  EXECUTE 'RESET ROLE';

  -- Change a recipient shown only on page two before attempting to send.
  UPDATE public."Person" SET "optionalNotificationsEnabled" = false WHERE id = prefix||'-page-53';
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    PERFORM public.send_current_staff_message(prefix||'-property','Pagination','Synthetic',false,first_page->>'snapshot',gen_random_uuid()::text);
    RAISE EXCEPTION 'page_two_change_did_not_invalidate_send';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
  END;
  first_page := public.preview_current_staff_message(prefix||'-property', false, 1,NULL,'Pagination','Synthetic');
  receipt := public.send_current_staff_message(prefix||'-property','Pagination','Synthetic',false,first_page->>'snapshot',gen_random_uuid()::text);
  EXECUTE 'RESET ROLE';
  IF (SELECT count(*) FROM public."Message" WHERE "staffMessageBatchId" = receipt->>'batchId') <> 53 THEN
    RAISE EXCEPTION 'send_did_not_include_full_audience';
  END IF;
END;
$audience_pages$;

DO $building_audience$
DECLARE
  prefix text := current_setting('ux.message_fixture');
  preview jsonb;
  receipt jsonb;
  operation_id text := gen_random_uuid()::text;
  job_id text;
BEGIN
  INSERT INTO public."Building"(id,"organizationId","propertyId",name) VALUES
    (prefix||'-building-a',prefix,prefix||'-property','Hus A'),
    (prefix||'-building-b',prefix,prefix||'-property','Hus B'),
    (prefix||'-building-other',prefix,prefix||'-empty','Annat hus');
  UPDATE public."Unit" SET "buildingId" = prefix||'-building-a' WHERE id = prefix||'-unit-2';
  UPDATE public."Unit" SET "buildingId" = prefix||'-building-b' WHERE id = prefix||'-unit-1';
  EXECUTE 'SET LOCAL ROLE authenticated';
  preview := public.preview_current_staff_message(prefix||'-property',true,1,prefix||'-building-a','Building','Test');
  IF preview->>'recipientCount' IS DISTINCT FROM '1' OR preview->>'buildingName' IS DISTINCT FROM 'Hus A' THEN
    RAISE EXCEPTION 'building_preview_scope_incorrect';
  END IF;
  BEGIN
    PERFORM public.preview_current_staff_message(prefix||'-property',true,1,prefix||'-building-other');
    RAISE EXCEPTION 'outside_property_building_preview_accepted';
  EXCEPTION WHEN no_data_found THEN NULL; END;
  BEGIN
    PERFORM public.send_current_staff_message(prefix||'-property','Building','Test',true,preview->>'snapshot',operation_id,prefix||'-building-b');
    RAISE EXCEPTION 'different_building_snapshot_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  receipt := public.send_current_staff_message(prefix||'-property','Building','Test',true,preview->>'snapshot',operation_id,prefix||'-building-a');
  IF receipt IS DISTINCT FROM public.send_current_staff_message(prefix||'-property','Building','Test',true,preview->>'snapshot',operation_id,prefix||'-building-a') THEN
    RAISE EXCEPTION 'building_receipt_not_replayed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.current_staff_message_history(0,10)->'items') item
    WHERE item->>'id'=receipt->>'batchId' AND item->>'buildingName' = 'Hus A') THEN
    RAISE EXCEPTION 'building_history_missing';
  END IF;
  EXECUTE 'RESET ROLE';
  -- Same recipient and recipient count, changed dwelling before confirmation.
  UPDATE public."Unit" SET "buildingId"=prefix||'-building-a' WHERE id=prefix||'-unit-3';
  UPDATE public."Contract" SET "startDate"=current_date-2 WHERE id=prefix||'-contract-3';
  UPDATE public."ContractParty" SET "personId"=prefix||'-a',role='CO_TENANT' WHERE "contractId"=prefix||'-contract-3';
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    PERFORM public.send_current_staff_message(prefix||'-property','Building','Test',true,preview->>'snapshot',gen_random_uuid()::text,prefix||'-building-a');
    RAISE EXCEPTION 'changed_dwelling_not_rechecked';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  EXECUTE 'RESET ROLE';
  IF (SELECT count(*) FROM public."Message" WHERE "staffMessageBatchId" = receipt->>'batchId') <> 1
    OR NOT EXISTS (SELECT 1 FROM public."Message" WHERE "staffMessageBatchId" = receipt->>'batchId'
      AND "recipientPersonId" = prefix||'-a' AND "relatedEntityId" = prefix||'-property') THEN
    RAISE EXCEPTION 'building_delivery_scope_incorrect';
  END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('ux.message_tenant_auth'))::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF public.current_person_inbox_context('staff_message',(SELECT id FROM public."Message" WHERE "staffMessageBatchId"=receipt->>'batchId'))->>'href'
    IS DISTINCT FROM '/mina-sidor/boende#boende-'||prefix||'-unit-2' THEN RAISE EXCEPTION 'wrong_building_context'; END IF;
  IF jsonb_array_length(public.current_person_inbox_context('staff_message',(SELECT id FROM public."Message"
    WHERE "staffMessageBatchId"=current_setting('ux.message_batch')))->'choices') IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'dwelling_choice_missing'; END IF;
  EXECUTE 'RESET ROLE';
  IF NOT EXISTS (SELECT 1 FROM public."AuditEvent" WHERE "entityId"=receipt->>'batchId'
    AND "after"->>'purpose'='Viktig driftinformation') THEN RAISE EXCEPTION 'operational_purpose_missing'; END IF;
  SELECT job.id INTO job_id FROM public."OutboxEvent" job JOIN public."Message" m ON m.id=job."aggregateId"
    WHERE m."staffMessageBatchId"=receipt->>'batchId' AND job."eventType"='portal.mail.message';
  IF NOT public.staff_mail_is_current(prefix,job_id,prefix||'-a',prefix||'-tenant@example.invalid')
    THEN RAISE EXCEPTION 'operational_recipient_not_eligible'; END IF;
  DELETE FROM public."RolePermission" WHERE "roleId"=prefix||'-sender-role' AND permission='messages:operational';
  IF public.staff_mail_is_current(prefix,job_id,prefix||'-a',prefix||'-tenant@example.invalid')
    THEN RAISE EXCEPTION 'revoked_operational_sender'; END IF;
  INSERT INTO public."RolePermission"("roleId",permission) VALUES(prefix||'-sender-role','messages:operational');
  -- Same mailbox and house, but a new co-tenancy must never inherit an old notice.
  IF public.current_person_inbox_context('staff_message',(SELECT id FROM public."Message" WHERE "staffMessageBatchId"=receipt->>'batchId'))->>'href'
    IS DISTINCT FROM '/mina-sidor/boende#boende-'||prefix||'-unit-2' THEN RAISE EXCEPTION 'old_notice_includes_new_dwelling'; END IF;
  UPDATE public."Contract" SET "endDate"=current_date-1 WHERE id=prefix||'-contract-2';
  IF public.current_person_inbox_context('staff_message',(SELECT id FROM public."Message" WHERE "staffMessageBatchId"=receipt->>'batchId'))
    IS NOT NULL THEN RAISE EXCEPTION 'replacement_contract_inherits_old_notice'; END IF;
  IF public.staff_mail_is_current(prefix,job_id,prefix||'-a',prefix||'-tenant@example.invalid')
    THEN RAISE EXCEPTION 'replacement_contract_inherits_old_mail'; END IF;
END;
$building_audience$;

DO $grants$
BEGIN
  IF has_function_privilege('anon','public.preview_current_staff_message(text,boolean)','execute')
    OR has_function_privilege('anon','public.send_current_staff_message(text,text,text,boolean,text,text)','execute')
    OR has_function_privilege('authenticated','public.staff_message_recipients(text,boolean)','execute')
    OR has_function_privilege('service_role','public.staff_message_recipients(text,boolean)','execute')
    OR has_table_privilege('authenticated','public."StaffMessageBatch"','INSERT') THEN RAISE EXCEPTION 'staff_message_grant_leak'; END IF;
END;
$grants$;

ROLLBACK;
