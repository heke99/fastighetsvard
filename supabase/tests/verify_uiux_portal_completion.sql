BEGIN;
DO $test$
DECLARE
  prefix text := gen_random_uuid()::text;
  own_auth uuid := gen_random_uuid(); other_auth uuid := gen_random_uuid(); contractor_auth uuid := gen_random_uuid();
  old_id text := repeat('a', 64); next_id text := repeat('b', 64); collision_id text := repeat('c', 64); foreign_id text := repeat('d', 64);
  original_profile jsonb := '{"firstName":"Test","lastName":"Owner","phone":"","address":"","postalCode":"","city":""}'::jsonb;
  result jsonb; replay jsonb; before_time timestamp; affected integer;
BEGIN
  INSERT INTO public."Organization" (id,name,"legalName") VALUES (prefix,'Portal completion test','Test AB');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES (prefix,'Test',prefix,'Test AB',true);
  INSERT INTO auth.users (id,email) VALUES (own_auth,prefix || '-own@example.invalid'),(other_auth,prefix || '-other@example.invalid'),(contractor_auth,prefix || '-contractor@example.invalid');
  INSERT INTO public."Person" (id,"organizationId","firstName","lastName") VALUES
    (prefix || '-own',prefix,'Test','Owner'),(prefix || '-other',prefix,'Test','Other');
  INSERT INTO public."Supplier" (id,"organizationId",name) VALUES (prefix || '-supplier',prefix,'Test supplier'),(prefix || '-other-supplier',prefix,'Other supplier');
  INSERT INTO public."User" (id,"authUserId","organizationId","personId",email,"isActive","supplierId") VALUES
    (prefix || '-own-user',own_auth,prefix,prefix || '-own',prefix || '-own@example.invalid',true,NULL),
    (prefix || '-other-user',other_auth,prefix,prefix || '-other',prefix || '-other@example.invalid',true,NULL),
    (prefix || '-contractor-user',contractor_auth,prefix,NULL,prefix || '-contractor@example.invalid',true,prefix || '-supplier');
  INSERT INTO public."Role" (id,"organizationId",name,slug,"isSystem") VALUES (prefix || '-contractor-role',prefix,'Contractor test','contractor',false);
  INSERT INTO public."UserRole" ("userId","roleId") VALUES (prefix || '-contractor-user',prefix || '-contractor-role');
  INSERT INTO public."Property" (id,"organizationId",name,address,city) VALUES (prefix || '-property',prefix,'Test property','Testgatan 1','Teststad');
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,status,address,city,rent)
    VALUES (prefix || '-unit',prefix,prefix || '-property','1','OFFICE','PUBLISHED','Testgatan 1','Teststad',5000);
  INSERT INTO public."Listing" (id,"organizationId","unitId",title,slug,description,category,status,rent)
    VALUES (prefix || '-listing',prefix,prefix || '-unit','Test office',prefix || '-listing','Test description','COMMERCIAL','PUBLISHED',5000);
  INSERT INTO public."Application" (id,"organizationId","listingId",status,"createdAt")
    SELECT prefix || '-application-' || lpad(n::text,3,'0'),prefix,prefix || '-listing','CLOSED',TIMESTAMP '2026-01-01 12:00:00' FROM generate_series(1,230) n;
  INSERT INTO public."ApplicationMember" ("applicationId","personId",role)
    SELECT prefix || '-application-' || lpad(n::text,3,'0'),prefix || '-own','MAIN_APPLICANT' FROM generate_series(1,230) n;
  INSERT INTO public."Application" (id,"organizationId","listingId",status) VALUES (prefix || '-other-application',prefix,prefix || '-listing','CLOSED');
  INSERT INTO public."ApplicationMember" ("applicationId","personId",role) VALUES (prefix || '-other-application',prefix || '-other','MAIN_APPLICANT');
  INSERT INTO public."Viewing" (id,"organizationId","listingId","startsAt","endsAt",location,notes)
    VALUES (prefix || '-viewing',prefix,prefix || '-listing',CURRENT_TIMESTAMP + INTERVAL '1 day',CURRENT_TIMESTAMP + INTERVAL '25 hours','Entrén på gården','INTERNAL_NOT_FOR_PORTAL');
  INSERT INTO public."ViewingAttendee" (id,"viewingId","personId",status) VALUES
    (prefix || '-booking',prefix || '-viewing',prefix || '-own','BOOKED'),(prefix || '-other-booking',prefix || '-viewing',prefix || '-other','WAITLISTED');
  INSERT INTO public."Contract" (id,"organizationId","unitId","contractNumber",status,"startDate",rent)
    VALUES (prefix || '-contract',prefix,prefix || '-unit','TEST-CONTRACT','ACTIVE',CURRENT_DATE - 2,5000);
  INSERT INTO public."ContractParty" ("contractId","personId",role) VALUES (prefix || '-contract',prefix || '-own','TENANT');
  INSERT INTO public."MaintenanceRequest" (id,"organizationId","personId","propertyId","unitId","requestNumber",category,title,description)
    VALUES (prefix || '-request',prefix,prefix || '-own',prefix || '-property',prefix || '-unit',1,'VVS','Test repair','Test description');
  INSERT INTO public."SavedSearch" (id,"organizationId","personId",name,criteria,"createdAt","updatedAt") VALUES
    (old_id,prefix,prefix || '-own','Old name','{"basePath":"/lediga-bostader","city":"A"}',TIMESTAMP '2026-01-01',TIMESTAMP '2026-01-01'),
    (collision_id,prefix,prefix || '-own','Existing','{"basePath":"/lediga-bostader","city":"C"}',TIMESTAMP '2026-01-01',TIMESTAMP '2026-01-01'),
    (foreign_id,prefix,prefix || '-other','Other person','{"basePath":"/lediga-bostader","city":"D"}',TIMESTAMP '2026-01-01',TIMESTAMP '2026-01-01');
  SELECT "updatedAt" INTO before_time FROM public."SavedSearch" WHERE id = old_id;
  INSERT INTO public."Message" (id,"organizationId","recipientPersonId",subject,body,"relatedEntityType","relatedEntityId","isImportant","createdAt")
    SELECT prefix || '-message-' || lpad(n::text,3,'0'),prefix,prefix || '-own','Test message ' || n,
      CASE WHEN n = 230 THEN 'Find literal %_ punctuation, () and "quotes"' ELSE 'Ordinary message' END,
      'maintenance_request',prefix || '-request',n = 230,TIMESTAMP '2026-01-01' FROM generate_series(1,230) n;
  INSERT INTO public."Message" (id,"organizationId","recipientPersonId",subject,body)
    VALUES (prefix || '-other-message',prefix,prefix || '-other','Private','Not for owner');
  INSERT INTO public."Notification" (id,"organizationId","personId","eventType",title,body,"relatedEntityType","relatedEntityId","isImportant")
    VALUES (prefix || '-notification',prefix,prefix || '-own','test','Test notification','Test','contract',prefix || '-contract',true);
  INSERT INTO public."Document" (id,"organizationId","contractId",type,title,version,"fileName","mimeType","sizeBytes","storageKey",sha256,"createdAt") VALUES
    (prefix || '-doc-v1',prefix,prefix || '-contract','OTHER','Same document',1,'test.pdf','application/pdf',100,prefix || '/test-v1.pdf','test',TIMESTAMP '2026-11-20'),
    (prefix || '-doc-v2',prefix,prefix || '-contract','OTHER','Same document',2,'test.pdf','application/pdf',100,prefix || '/test-v2.pdf','test',TIMESTAMP '2026-11-01');
  INSERT INTO public."WorkOrder" (id,"organizationId","supplierId","orderNumber",status,title,description,"scheduledAt")
    SELECT prefix || '-order-' || n,prefix,prefix || '-supplier',n,'BOOKED','Calendar test','Test',TIMESTAMP '2026-03-29 00:30:00' FROM generate_series(1,60) n;
  INSERT INTO public."WorkOrder" (id,"organizationId","supplierId","orderNumber",status,title,description,"scheduledAt") VALUES
    (prefix || '-late-march',prefix,prefix || '-supplier',61,'IN_PROGRESS','Late March','Test',TIMESTAMP '2026-03-31 22:30:00'),
    (prefix || '-late-february',prefix,prefix || '-supplier',62,'BOOKED','Start March','Test',TIMESTAMP '2026-02-28 23:30:00'),
    (prefix || '-cancelled',prefix,prefix || '-supplier',63,'CANCELLED','Cancelled','Test',TIMESTAMP '2026-03-29 00:30:00'),
    (prefix || '-other-order',prefix,prefix || '-other-supplier',64,'BOOKED','Other company','Test',TIMESTAMP '2026-03-29 00:30:00');

  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claim.sub',own_auth::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',own_auth)::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  result := public.update_my_saved_search(old_id,next_id,'Updated name','{"basePath":"/lediga-bostader","city":"B","featured":"1"}',before_time);
  replay := public.update_my_saved_search(old_id,next_id,'Updated name','{"basePath":"/lediga-bostader","city":"B","featured":"1"}',before_time);
  IF result IS DISTINCT FROM replay OR result->>'id' <> next_id OR EXISTS(SELECT 1 FROM public."SavedSearch" WHERE id = old_id)
    OR NOT EXISTS(SELECT 1 FROM public."SavedSearch" WHERE id = next_id AND name = 'Updated name' AND "createdAt" = TIMESTAMP '2026-01-01' AND criteria->>'featured' = '1' AND NOT "emailAlerts") THEN
    RAISE EXCEPTION 'saved_search_edit_not_atomic_or_replayable';
  END IF;
  BEGIN
    PERFORM public.update_my_saved_search(next_id,next_id,'Invalid featured','{"basePath":"/lediga-bostader","city":"B","featured":"0"}',(result->>'updatedAt')::timestamp);
    RAISE EXCEPTION 'invalid_featured_filter_was_accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
  BEGIN
    PERFORM public.update_my_saved_search(next_id,next_id,'Unknown filter','{"basePath":"/lediga-bostader","unknownFilter":"1"}',(result->>'updatedAt')::timestamp);
    RAISE EXCEPTION 'unknown_filter_was_accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
  BEGIN
    PERFORM public.update_my_saved_search(next_id,next_id,'Stale overwrite','{"basePath":"/lediga-bostader","city":"B","featured":"1"}',before_time);
    RAISE EXCEPTION 'stale_edit_was_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.update_my_saved_search(next_id,collision_id,'Collision','{"basePath":"/lediga-bostader","city":"C"}',(result->>'updatedAt')::timestamp);
    RAISE EXCEPTION 'existing_search_was_overwritten';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.update_my_saved_search(foreign_id,foreign_id,'Foreign edit','{"basePath":"/lediga-bostader","city":"D"}',before_time);
    RAISE EXCEPTION 'foreign_search_was_editable';
  EXCEPTION WHEN no_data_found THEN NULL; END;
  result := public.update_my_contact_profile(prefix || '-own', original_profile, '{"phone":"123"}');
  replay := public.update_my_contact_profile(prefix || '-own', original_profile, '{"phone":"123"}');
  IF result IS DISTINCT FROM replay OR result->'profile'->>'phone' IS DISTINCT FROM '123' THEN
    RAISE EXCEPTION 'profile_receipt_incorrect';
  END IF;
  result := public.update_my_contact_profile(prefix || '-own', original_profile, '{"city":"Test"}');
  IF result->>'conflict' IS DISTINCT FROM 'true' OR result->'changed' IS DISTINCT FROM '["phone"]'::jsonb THEN
    RAISE EXCEPTION 'profile_stale_change_accepted';
  END IF;
  BEGIN
    PERFORM public.update_my_contact_profile(prefix || '-other',original_profile,'{"city":"Test"}');
    RAISE EXCEPTION 'foreign_person_changed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM public.set_my_optional_notifications(false,true);
  PERFORM public.set_my_optional_notifications(false,true);
  BEGIN
    PERFORM public.set_my_optional_notifications(true,true);
    RAISE EXCEPTION 'stale_preference_restored';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  IF NOT EXISTS (SELECT 1 FROM public."Person" WHERE id = prefix || '-own' AND NOT "optionalNotificationsEnabled") THEN RAISE EXCEPTION 'preference_not_saved'; END IF;

  result := public.current_person_application_catalog_page(NULL,200,50);
  IF (result->>'total')::integer <> 230 OR jsonb_array_length(result->'items') <> 30 THEN RAISE EXCEPTION 'application_history_truncated_or_foreign'; END IF;
  result := public.current_person_application_catalog_page(ARRAY['SUBMITTED']::public."ApplicationStatus"[],0,50);
  IF (result->>'total')::integer <> 0 THEN RAISE EXCEPTION 'application_filter_not_applied'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.current_person_viewing_booking_details(prefix || '-booking',0) WHERE location = 'Entrén på gården' AND address = 'Testgatan 1')
    OR EXISTS (SELECT 1 FROM public.current_person_viewing_booking_details(prefix || '-other-booking',0)) THEN RAISE EXCEPTION 'viewing_details_crossed_owner_scope'; END IF;
  SELECT to_jsonb(v) INTO result FROM public.current_person_viewing_booking_details(prefix || '-booking',0) v;
  IF result::text LIKE '%INTERNAL_NOT_FOR_PORTAL%' OR result ? 'notes' THEN RAISE EXCEPTION 'internal_viewing_notes_exposed'; END IF;

  result := public.current_person_inbox_page('message',200,50,false,NULL,NULL,NULL,false);
  IF (result->>'total')::integer <> 230 OR jsonb_array_length(result->'items') <> 30 THEN RAISE EXCEPTION 'inbox_paging_truncated_or_foreign'; END IF;
  result := public.current_person_inbox_page('message',0,50,false,'%_',NULL,NULL,false);
  IF (result->>'total')::integer <> 1 OR result->'items'->0->>'id' <> prefix || '-message-230' THEN RAISE EXCEPTION 'inbox_search_is_not_literal_or_did_not_search_body'; END IF;
  result := public.current_person_inbox_page('message',0,50,false,NULL,'maintenance_request',prefix || '-request',true);
  IF (result->>'total')::integer <> 1 THEN RAISE EXCEPTION 'inbox_importance_or_group_filter_wrong'; END IF;
  IF public.current_person_inbox_context('contract',prefix || '-contract')->>'href' <> '/mina-sidor/avtal/' || prefix || '-contract'
    OR public.current_person_inbox_context('maintenance_request',prefix || '-request') IS NULL
    OR public.current_person_inbox_context('application',prefix || '-other-application') IS NOT NULL THEN RAISE EXCEPTION 'inbox_deeplink_authorization_wrong'; END IF;
  UPDATE public."Message" SET "readAt" = CURRENT_TIMESTAMP WHERE id = prefix || '-message-230';
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 1 THEN RAISE EXCEPTION 'own_message_read_receipt_denied'; END IF;
  UPDATE public."Notification" SET "readAt" = CURRENT_TIMESTAMP WHERE id = prefix || '-notification';
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 1 THEN RAISE EXCEPTION 'own_notification_read_receipt_denied'; END IF;
  UPDATE public."Message" SET "readAt" = CURRENT_TIMESTAMP WHERE id = prefix || '-other-message';
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 0 THEN RAISE EXCEPTION 'foreign_read_receipt_written'; END IF;
  BEGIN
    UPDATE public."Message" SET body = 'Tampered' WHERE id = prefix || '-message-230';
    RAISE EXCEPTION 'recipient_can_edit_message_body';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE public."Message" SET "relatedEntityType" = 'property', "relatedEntityId" = prefix || '-property' WHERE id = prefix || '-message-230';
    RAISE EXCEPTION 'recipient_can_edit_message_context';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE public."Notification" SET "isImportant" = false WHERE id = prefix || '-notification';
    RAISE EXCEPTION 'recipient_can_edit_notification_importance';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  result := public.current_person_document_catalog_page(NULL,0,50,NULL,NULL);
  IF (result->>'total')::integer <> 2 OR result->'items'->0->>'id' <> prefix || '-doc-v2'
    OR result->'items'->0->'contract'->>'address' <> 'Testgatan 1'
    OR result->'items'->0 ? 'storageKey' THEN RAISE EXCEPTION 'document_version_order_or_safe_group_metadata_wrong'; END IF;
  BEGIN
    PERFORM public.current_contractor_work_order_calendar(DATE '2026-03-01',NULL,0,50);
    RAISE EXCEPTION 'tenant_can_read_contractor_calendar';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  EXECUTE 'RESET ROLE';
  IF (SELECT count(*) FROM public."AuditEvent" WHERE "organizationId" = prefix AND action = 'saved_search_updated') <> 1
    OR (SELECT count(*) FROM public."AuditEvent" WHERE "organizationId" = prefix AND action = 'profile_updated') <> 1
    OR (SELECT count(*) FROM public."AuditEvent" WHERE "organizationId" = prefix AND action = 'optional_notifications_updated') <> 1
    OR NOT (SELECT "optionalNotificationsEnabled" FROM public."Person" WHERE id = prefix || '-other') THEN RAISE EXCEPTION 'edit_replay_or_preferences_audit_scope_wrong'; END IF;
  PERFORM set_config('request.jwt.claim.sub',other_auth::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',other_auth)::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF public.current_person_inbox_context('contract',prefix || '-contract') IS NOT NULL
    OR public.current_person_inbox_context('maintenance_request',prefix || '-request') IS NOT NULL
    OR (public.current_person_application_catalog_page(NULL,0,50)->>'total')::integer <> 1 THEN RAISE EXCEPTION 'other_person_can_read_owned_context'; END IF;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub',contractor_auth::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',contractor_auth)::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  result := public.current_contractor_work_order_calendar(DATE '2026-03-01',DATE '2026-03-29',50,50);
  IF (result->>'total')::integer <> 60 OR jsonb_array_length(result->'items') <> 10
    OR (result->'days'->>'2026-03-01')::integer <> 1 OR (result->'days'->>'2026-03-29')::integer <> 60
    OR (result->'days' ? '2026-04-01') THEN RAISE EXCEPTION 'calendar_scope_paging_or_stockholm_dst_wrong'; END IF;
  result := public.current_contractor_work_order_calendar(DATE '2026-04-01',DATE '2026-04-01',0,50);
  IF (result->>'total')::integer <> 1 OR result->'items'->0->>'id' <> prefix || '-late-march' THEN RAISE EXCEPTION 'calendar_month_boundary_wrong'; END IF;
  EXECUTE 'RESET ROLE';
END
$test$;
ROLLBACK;
