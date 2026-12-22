-- Personal read receipts and explicit service dates. Synthetic fixture only.
BEGIN;

CREATE FUNCTION pg_temp.expect_staff_state_error(p_sql text,p_code text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog,public,pg_temp AS $helper$
BEGIN
  BEGIN EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE IS DISTINCT FROM p_code THEN RAISE EXCEPTION 'wrong_error: expected %, got % (%)',p_code,SQLSTATE,SQLERRM; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'expected_error_not_raised: %',p_code;
END;
$helper$;
CREATE FUNCTION pg_temp.staff_state_sign_in(p_actor text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog,public,pg_temp AS $helper$
DECLARE actor text := current_setting('ux.staff_state.actors')::jsonb->>p_actor;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'unknown_fixture_actor'; END IF;
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claim.sub',actor,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',actor)::text,true);
END;
$helper$;
REVOKE ALL ON FUNCTION pg_temp.expect_staff_state_error(text,text),pg_temp.staff_state_sign_in(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pg_temp.expect_staff_state_error(text,text),pg_temp.staff_state_sign_in(text) TO authenticated,anon,service_role;
DO $temp_access$ BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO authenticated,anon,service_role',(SELECT nspname FROM pg_namespace WHERE oid=pg_my_temp_schema()));
END; $temp_access$;

DO $fixture$
DECLARE
  prefix text := 'staff-state-'||gen_random_uuid()::text;
  label text;
  actor uuid;
  actors jsonb := '{}';
  today date := (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date;
BEGIN
  PERFORM set_config('ux.staff_state.prefix',prefix,true);
  INSERT INTO public."Organization"(id,name,"legalName") VALUES(prefix,'Staff state fixture','Staff State Fixture AB'),(prefix||'-foreign','Foreign fixture','Foreign Fixture AB');
  INSERT INTO public."Brand"("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES
    (prefix,'Staff fixture',prefix,'Staff State Fixture AB',true),(prefix||'-foreign','Foreign fixture',prefix||'-foreign','Foreign Fixture AB',true);
  INSERT INTO public."Property"(id,"organizationId",name,address,city) VALUES
    (prefix||'-property',prefix,'Fixture','Testgatan 1','Teststad'),
    (prefix||'-foreign-property',prefix||'-foreign','Foreign fixture','Testgatan 2','Teststad');
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,address,city)
    VALUES(prefix||'-unit',prefix,prefix||'-property','1','APARTMENT','Testgatan 1','Teststad');
  INSERT INTO public."Person"(id,"organizationId","firstName","lastName","protectedIdentity") VALUES
    (prefix||'-resident',prefix,'Fixture','Resident',false),
    (prefix||'-protected',prefix,'Protected','Fixture',true),
    (prefix||'-foreign-person',prefix||'-foreign','Foreign','Resident',false);
  FOREACH label IN ARRAY ARRAY['a','b','readonly','tenant','scoped','inactive','foreign','personreader','fakeowner','owner'] LOOP
    actor := gen_random_uuid(); actors := actors||jsonb_build_object(label,actor::text);
    INSERT INTO auth.users(id,email) VALUES(actor,prefix||'-'||label||'@example.invalid');
    INSERT INTO public."User"(id,"authUserId","organizationId","personId",email,"isActive")
      VALUES(prefix||'-'||label,actor,CASE WHEN label='foreign' THEN prefix||'-foreign' ELSE prefix END,
        CASE WHEN label='tenant' THEN prefix||'-resident' END,prefix||'-'||label||'@example.invalid',label<>'inactive');
  END LOOP;
  PERFORM set_config('ux.staff_state.actors',actors::text,true);
  INSERT INTO public."Role"(id,"organizationId",name,slug,"isSystem") VALUES
    (prefix||'-writer-role',prefix,'Maintenance writer','maintenance-writer',false),
    (prefix||'-reader-role',prefix,'Maintenance reader','maintenance-reader',false),
    (prefix||'-person-role',prefix,'Person reader','person-reader',false),
    (prefix||'-fake-role',prefix,'Legacy local owner','superadmin',false),
    (prefix||'-foreign-role',prefix||'-foreign','Foreign writer','foreign-writer',false);
  INSERT INTO public."RolePermission"("roleId",permission) VALUES
    (prefix||'-writer-role','maintenance:read'),(prefix||'-writer-role','maintenance:update'),
    (prefix||'-reader-role','maintenance:read'),
    (prefix||'-person-role','maintenance:read'),(prefix||'-person-role','persons:read'),
    (prefix||'-fake-role','maintenance:read'),(prefix||'-fake-role','persons:read'),
    (prefix||'-foreign-role','maintenance:read'),(prefix||'-foreign-role','maintenance:update');
  INSERT INTO public."UserRole"("userId","roleId","propertyId") VALUES
    (prefix||'-a',prefix||'-writer-role',NULL),(prefix||'-b',prefix||'-writer-role',NULL),
    (prefix||'-readonly',prefix||'-reader-role',NULL),(prefix||'-inactive',prefix||'-writer-role',NULL),
    (prefix||'-scoped',prefix||'-writer-role',prefix||'-property'),
    (prefix||'-personreader',prefix||'-person-role',NULL),(prefix||'-fakeowner',prefix||'-fake-role',NULL),
    (prefix||'-foreign',prefix||'-foreign-role',NULL);
  INSERT INTO public."UserRole"("userId","roleId")
    SELECT prefix||'-owner',id FROM public."Role" WHERE "organizationId" IS NULL AND "isSystem" AND slug='superadmin';
  IF NOT FOUND THEN RAISE EXCEPTION 'canonical_owner_role_missing'; END IF;

  INSERT INTO public."MaintenanceRequest"(id,"organizationId","propertyId","unitId","personId",title,description,category,"contactPhone",status,"createdAt","requestNumber") VALUES
    (prefix||'-main',prefix,prefix||'-property',prefix||'-unit',prefix||'-resident','Original resident request','Original description','VVS','fixture-contact','RECEIVED','2020-01-01',1),
    (prefix||'-protected-case',prefix,prefix||'-property',prefix||'-unit',prefix||'-protected','Protected request','Protected fixture description','VVS','must-not-be-returned','RECEIVED','2020-01-01',2),
    (prefix||'-staff-only',prefix,prefix||'-property',prefix||'-unit',NULL,'Staff request','Staff fixture description','VVS',NULL,'RECEIVED','2020-01-01',3),
    (prefix||'-foreign-case',prefix||'-foreign',prefix||'-foreign-property',NULL,prefix||'-foreign-person','Foreign request','Foreign fixture description','VVS',NULL,'RECEIVED','2020-01-01',1);
  INSERT INTO public."MaintenanceRequest"(id,"organizationId","propertyId","unitId","personId",title,description,category,status,priority,"isEmergency","createdAt","requestNumber")
    SELECT prefix||'-page-'||n,prefix,prefix||'-property',prefix||'-unit',prefix||'-resident','Paging fixture '||n,'Paging description','VVS','RECEIVED',
      CASE WHEN n=55 THEN 'URGENT' ELSE 'NORMAL' END::public."MaintenancePriority",n=55,'2021-01-01'::timestamp+make_interval(mins=>n),n+10
      FROM generate_series(1,55) n;
  INSERT INTO public."MaintenanceRequest"(id,"organizationId","propertyId",title,description,category,status,"serviceDueDate","requestNumber") VALUES
    (prefix||'-due-late',prefix,prefix||'-property','Date fixture late','Date fixture','El','RECEIVED',today-1,101),
    (prefix||'-due-today',prefix,prefix||'-property','Date fixture today','Date fixture','El','RECEIVED',today,102),
    (prefix||'-due-future',prefix,prefix||'-property','Date fixture future','Date fixture','El','RECEIVED',today+3,103),
    (prefix||'-due-closed',prefix,prefix||'-property','Date fixture closed','Date fixture','El','CLOSED',today-1,104),
    (prefix||'-due-rejected',prefix,prefix||'-property','Date fixture rejected','Date fixture','El','REJECTED',today-1,105),
    (prefix||'-due-none',prefix,prefix||'-property','Date fixture none','Date fixture','El','RECEIVED',NULL,106);
  INSERT INTO public."MaintenanceComment"(id,"requestId","authorUserId","authorPersonId","authorName",body,"isInternal") VALUES
    (prefix||'-internal',prefix||'-main',prefix||'-a',prefix||'-resident','Fixture','Internal text',true),
    (prefix||'-legacy',prefix||'-main',prefix||'-tenant',NULL,'Fixture','Legacy unknown provenance',false),
    (prefix||'-foreign-comment',prefix||'-foreign-case',prefix||'-foreign',NULL,'Foreign fixture','Foreign shared text',false);
END;
$fixture$;

SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claim.role','service_role',true),set_config('request.jwt.claims','{"role":"service_role"}',true);
DO $replies$
DECLARE prefix text := current_setting('ux.staff_state.prefix');
BEGIN
  PERFORM public.add_shared_maintenance_reply(prefix,prefix||'-main',prefix||'-tenant',prefix||'-resident','Fixture resident','Resident first');
  PERFORM public.add_shared_maintenance_reply(prefix,prefix||'-main',prefix||'-tenant',prefix||'-resident','Fixture resident','Resident second');
  PERFORM public.add_shared_maintenance_reply(prefix,prefix||'-main',prefix||'-a',NULL,'Fixture staff','Staff shared reply');
END;
$replies$;
RESET ROLE;
DO $capture$
DECLARE prefix text := current_setting('ux.staff_state.prefix'); ids text[];
BEGIN
  SELECT array_agg(id ORDER BY id) INTO ids FROM public."MaintenanceComment"
    WHERE "requestId"=prefix||'-main' AND body IN ('Resident first','Resident second');
  IF cardinality(ids)<>2 OR EXISTS (SELECT 1 FROM public."MaintenanceComment" WHERE id=ANY(ids) AND "authorPersonId" IS DISTINCT FROM prefix||'-resident') THEN
    RAISE EXCEPTION 'canonical_resident_provenance_missing';
  END IF;
  PERFORM set_config('ux.staff_state.displayed',array_to_json(ids)::text,true);
END;
$capture$;

SET LOCAL ROLE authenticated;
SELECT pg_temp.staff_state_sign_in('a');
DO $initial_read$
DECLARE prefix text := current_setting('ux.staff_state.prefix'); result jsonb; item jsonb;
BEGIN
  result := public.current_staff_maintenance_queue(jsonb_build_object('requestId',prefix||'-main','status','all'));
  item := result->'items'->0;
  IF (result->>'total')::integer<>1 OR (item->>'unreadCount')::integer<>3 THEN RAISE EXCEPTION 'resident_unread_provenance_incorrect'; END IF;
  PERFORM set_config('ux.staff_state.snapshot',item->>'initialSnapshot',true);
  result := public.current_staff_maintenance_queue(jsonb_build_object('requestId',prefix||'-staff-only','status','all'));
  IF (result#>>'{items,0,unreadCount}')::integer<>0 THEN RAISE EXCEPTION 'staff_request_counted_as_resident'; END IF;
  result := public.current_staff_maintenance_queue(jsonb_build_object('requestId',prefix||'-protected-case','status','all'));
  IF result#>>'{items,0,contactPhone}' IS NOT NULL THEN RAISE EXCEPTION 'protected_contact_phone_leaked'; END IF;
  PERFORM pg_temp.expect_staff_state_error('SELECT 1 FROM public."MaintenanceCommunicationRead"','42501');
END;
$initial_read$;
RESET ROLE;
DO $read_is_pure$ BEGIN
  IF EXISTS (SELECT 1 FROM public."MaintenanceCommunicationRead" WHERE "organizationId"=current_setting('ux.staff_state.prefix')) THEN
    RAISE EXCEPTION 'queue_read_acknowledged_unseen_communication';
  END IF;
END; $read_is_pure$;

-- A new reply arrives after the page's exact IDs were captured.
SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claim.role','service_role',true),set_config('request.jwt.claims','{"role":"service_role"}',true);
DO $late_reply$ DECLARE prefix text := current_setting('ux.staff_state.prefix'); BEGIN
  PERFORM public.add_shared_maintenance_reply(prefix,prefix||'-main',prefix||'-tenant',prefix||'-resident','Fixture resident','Later resident reply');
END; $late_reply$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT pg_temp.staff_state_sign_in('a');
DO $acknowledge_a$
DECLARE prefix text := current_setting('ux.staff_state.prefix'); ids text[]; result jsonb; changed integer;
BEGIN
  SELECT array_agg(value) INTO ids FROM jsonb_array_elements_text(current_setting('ux.staff_state.displayed')::jsonb) AS elements(value);
  changed := public.acknowledge_current_staff_maintenance(prefix||'-main',ids,current_setting('ux.staff_state.snapshot'));
  IF changed<>3 THEN RAISE EXCEPTION 'displayed_snapshot_not_acknowledged'; END IF;
  IF public.acknowledge_current_staff_maintenance(prefix||'-main',ids,current_setting('ux.staff_state.snapshot'))<>0 THEN RAISE EXCEPTION 'read_receipt_not_idempotent'; END IF;
  result := public.current_staff_maintenance_queue(jsonb_build_object('requestId',prefix||'-main','status','all'));
  IF (result#>>'{items,0,unreadCount}')::integer<>1 THEN RAISE EXCEPTION 'later_reply_was_silently_acknowledged'; END IF;
  PERFORM pg_temp.expect_staff_state_error(format('SELECT public.acknowledge_current_staff_maintenance(%L,ARRAY[%L],NULL)',prefix||'-main',prefix||'-internal'),'42501');
  PERFORM pg_temp.expect_staff_state_error(format('SELECT public.acknowledge_current_staff_maintenance(%L,ARRAY[%L],NULL)',prefix||'-main',prefix||'-foreign-comment'),'42501');
  PERFORM pg_temp.expect_staff_state_error(format('SELECT public.acknowledge_current_staff_maintenance(%L,ARRAY[%L,%L],NULL)',prefix||'-main',ids[1],ids[1]),'22023');
  PERFORM pg_temp.expect_staff_state_error(format('SELECT public.acknowledge_current_staff_maintenance(%L,NULL,NULL)',prefix||'-main'),'22023');
END;
$acknowledge_a$;
SELECT pg_temp.staff_state_sign_in('b');
DO $personal_isolation$
DECLARE prefix text := current_setting('ux.staff_state.prefix'); result jsonb;
BEGIN
  result := public.current_staff_maintenance_queue(jsonb_build_object('requestId',prefix||'-main','status','all'));
  IF (result#>>'{items,0,unreadCount}')::integer<>4 THEN RAISE EXCEPTION 'one_staff_user_cleared_another_user_unread'; END IF;
END;
$personal_isolation$;
RESET ROLE;
DO $changed_original$
DECLARE prefix text := current_setting('ux.staff_state.prefix'); later_id text;
BEGIN
  IF (SELECT count(*) FROM public."MaintenanceCommunicationRead" WHERE "requestId"=prefix||'-main' AND "userId"=prefix||'-a')<>3 THEN RAISE EXCEPTION 'unexpected_personal_receipt_count'; END IF;
  SELECT c.id INTO later_id FROM public."MaintenanceComment" c WHERE "requestId"=prefix||'-main' AND body='Later resident reply';
  PERFORM set_config('ux.staff_state.later',later_id,true);
  UPDATE public."MaintenanceRequest" SET description='Changed original description' WHERE id=prefix||'-main';
END;
$changed_original$;
SET LOCAL ROLE authenticated;
SELECT pg_temp.staff_state_sign_in('a');
DO $stale_original$
DECLARE prefix text := current_setting('ux.staff_state.prefix'); result jsonb;
BEGIN
  PERFORM pg_temp.expect_staff_state_error(format('SELECT public.acknowledge_current_staff_maintenance(%L,ARRAY[%L],%L)',
    prefix||'-main',current_setting('ux.staff_state.later'),current_setting('ux.staff_state.snapshot')),'PT409');
  result := public.current_staff_maintenance_queue(jsonb_build_object('requestId',prefix||'-main','status','all'));
  IF (result#>>'{items,0,unreadCount}')::integer<>2 THEN RAISE EXCEPTION 'stale_original_hash_acknowledged_new_content'; END IF;
  PERFORM set_config('ux.staff_state.fresh_snapshot',result#>>'{items,0,initialSnapshot}',true);
END;
$stale_original$;
RESET ROLE;
DO $atomic_snapshot$ DECLARE prefix text := current_setting('ux.staff_state.prefix'); BEGIN
  IF (SELECT count(*) FROM public."MaintenanceCommunicationRead" WHERE "requestId"=prefix||'-main' AND "userId"=prefix||'-a')<>3
    OR EXISTS (SELECT 1 FROM public."MaintenanceCommunicationRead" WHERE "commentId"=current_setting('ux.staff_state.later') AND "userId"=prefix||'-a') THEN
    RAISE EXCEPTION 'stale_snapshot_left_partial_receipts';
  END IF;
  BEGIN
    INSERT INTO public."MaintenanceCommunicationRead"("organizationId","requestId","userId") VALUES(prefix,prefix||'-main',prefix||'-b');
    RAISE EXCEPTION 'null_initial_snapshot_constraint_missing';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END; $atomic_snapshot$;

SET LOCAL ROLE authenticated;
SELECT pg_temp.staff_state_sign_in('a');
DO $filters_and_dates$
DECLARE prefix text := current_setting('ux.staff_state.prefix'); result jsonb; page2 jsonb; snapshot text; receipt jsonb; today date := (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date;
BEGIN
  result := public.current_staff_maintenance_queue('{"search":"Paging fixture","status":"all","unreadOnly":true}',0,50);
  page2 := public.current_staff_maintenance_queue('{"search":"Paging fixture","status":"all","unreadOnly":true}',50,50);
  IF (result->>'total')::integer<>55 OR jsonb_array_length(result->'items')<>50 OR jsonb_array_length(page2->'items')<>5
    OR result#>>'{items,0,id}' IS DISTINCT FROM prefix||'-page-55' THEN RAISE EXCEPTION 'paged_unread_count_or_priority_order_wrong'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(result->'items') a JOIN jsonb_array_elements(page2->'items') b ON a->>'id'=b->>'id') THEN RAISE EXCEPTION 'duplicate_queue_page_rows'; END IF;
  result := public.current_staff_maintenance_queue('{"search":"Paging fixture","status":"all","unreadOnly":true}',500,50);
  IF (result->>'total')::integer<>55 OR jsonb_array_length(result->'items')<>0 THEN RAISE EXCEPTION 'empty_page_lost_exact_count'; END IF;
  result := public.current_staff_maintenance_queue(jsonb_build_object('requestId',prefix||'-page-1','status','all'));
  snapshot := result#>>'{items,0,initialSnapshot}';
  PERFORM public.acknowledge_current_staff_maintenance(prefix||'-page-1',ARRAY[]::text[],snapshot);
  result := public.current_staff_maintenance_queue('{"search":"Paging fixture","status":"all","unreadOnly":true}',0,50);
  IF (result->>'total')::integer<>54 THEN RAISE EXCEPTION 'unread_filter_applied_after_page'; END IF;
  result := public.current_staff_maintenance_queue('{"search":"Paging fixture","priority":"URGENT","status":"all"}');
  IF (result->>'total')::integer<>1 THEN RAISE EXCEPTION 'priority_filter_wrong'; END IF;
  result := public.current_staff_maintenance_queue('{"search":"Paging fixture","oldest":true,"status":"all"}');
  IF result#>>'{items,1,id}' IS DISTINCT FROM prefix||'-page-1' THEN RAISE EXCEPTION 'oldest_sort_wrong'; END IF;
  result := public.current_staff_maintenance_queue(jsonb_build_object('requestId',prefix||'-main','status','all'));
  result := public.current_staff_maintenance_queue(jsonb_build_object('search','#'||(result#>>'{items,0,requestNumber}'),'status','all'));
  IF (result->>'total')::integer<>1 OR result#>>'{items,0,id}' IS DISTINCT FROM prefix||'-main' THEN RAISE EXCEPTION 'numeric_request_search_wrong'; END IF;
  result := public.current_staff_maintenance_queue(jsonb_build_object('propertyId',prefix||'-foreign-property','status','all'));
  IF (result->>'total')::integer<>0 THEN RAISE EXCEPTION 'foreign_property_filter_leaked_rows'; END IF;
  PERFORM pg_temp.expect_staff_state_error('SELECT public.current_staff_maintenance_queue(''[]'')','22023');
  PERFORM pg_temp.expect_staff_state_error('SELECT public.current_staff_maintenance_queue(''{}'',-1,50)','22023');
  -- UI/UX page-size selection now permits 100 rows. Keep the upper boundary
  -- assertion at cap+1; the dedicated paging suite proves the full 100+5 pages.
  PERFORM public.current_staff_maintenance_queue('{}',0,100);
  PERFORM pg_temp.expect_staff_state_error('SELECT public.current_staff_maintenance_queue(''{}'',0,101)','22023');
  FOR result IN SELECT public.current_staff_maintenance_queue(jsonb_build_object('category','El','status','all','due',f.kind))||jsonb_build_object('expected',f.amount)
    FROM (VALUES('overdue',1),('upcoming',2),('none',1),('set',5)) AS f(kind,amount) LOOP
    IF (result->>'total')::integer<>(result->>'expected')::integer THEN RAISE EXCEPTION 'service_due_filter_count_wrong'; END IF;
  END LOOP;
  result := public.current_staff_maintenance_queue('{"category":"El","status":"all","exactStatus":"CLOSED"}');
  IF (result->>'total')::integer<>1 OR result#>>'{items,0,serviceDueState}'<>'closed' THEN RAISE EXCEPTION 'closed_due_state_wrong'; END IF;
  result := public.current_staff_maintenance_queue(jsonb_build_object('requestId',prefix||'-due-today','status','all'));
  IF result#>>'{items,0,serviceDueState}'<>'today' THEN RAISE EXCEPTION 'stockholm_calendar_date_wrong'; END IF;

  receipt := public.set_current_staff_maintenance_due_date(prefix||'-main',today-1,0);
  IF (receipt->>'serviceDueVersion')::integer<>1 OR (receipt->>'serviceDueDate')::date<>today-1 THEN RAISE EXCEPTION 'service_date_not_saved'; END IF;
  IF public.set_current_staff_maintenance_due_date(prefix||'-main',today-1,1) IS DISTINCT FROM receipt THEN RAISE EXCEPTION 'same_due_date_not_noop'; END IF;
  PERFORM pg_temp.expect_staff_state_error(format('SELECT public.set_current_staff_maintenance_due_date(%L,%L,0)',prefix||'-main',(today+1)::text),'PT409');
  result := public.current_staff_maintenance_queue(jsonb_build_object('requestId',prefix||'-main','status','all'));
  IF result#>>'{items,0,serviceDueState}'<>'overdue' OR result#>>'{items,0,status}'<>'RECEIVED'
    OR result#>>'{items,0,initialSnapshot}' IS DISTINCT FROM current_setting('ux.staff_state.fresh_snapshot') THEN RAISE EXCEPTION 'service_date_changed_status_or_communication_snapshot'; END IF;
  receipt := public.set_current_staff_maintenance_due_date(prefix||'-main',NULL,1);
  IF receipt->>'serviceDueDate' IS NOT NULL OR (receipt->>'serviceDueVersion')::integer<>2 THEN RAISE EXCEPTION 'service_date_not_cleared'; END IF;
  IF public.set_current_staff_maintenance_due_date(prefix||'-main',NULL,2) IS DISTINCT FROM receipt THEN RAISE EXCEPTION 'cleared_due_date_not_noop'; END IF;
  PERFORM pg_temp.expect_staff_state_error(format('SELECT public.set_current_staff_maintenance_due_date(%L,''infinity'',2)',prefix||'-main'),'22023');
  PERFORM pg_temp.expect_staff_state_error(format('SELECT public.set_current_staff_maintenance_due_date(%L,NULL,-1)',prefix||'-main'),'22023');
END;
$filters_and_dates$;
RESET ROLE;
DO $due_audit$ DECLARE prefix text := current_setting('ux.staff_state.prefix'); BEGIN
  IF (SELECT count(*) FROM public."AuditEvent" WHERE "entityId"=prefix||'-main' AND action='maintenance_service_due_date_changed')<>2
    OR (SELECT "serviceDueVersion" FROM public."MaintenanceRequest" WHERE id=prefix||'-main')<>2
    OR (SELECT "serviceDueDate" FROM public."MaintenanceRequest" WHERE id=prefix||'-main') IS NOT NULL THEN
    RAISE EXCEPTION 'deadline_noop_conflict_or_audit_incorrect';
  END IF;
END; $due_audit$;

SET LOCAL ROLE authenticated;
DO $denied_users$
DECLARE prefix text := current_setting('ux.staff_state.prefix'); actor text;
BEGIN
  FOREACH actor IN ARRAY ARRAY['tenant','scoped','inactive'] LOOP
    PERFORM pg_temp.staff_state_sign_in(actor);
    PERFORM pg_temp.expect_staff_state_error('SELECT public.current_staff_maintenance_queue()','42501');
    PERFORM pg_temp.expect_staff_state_error(format('SELECT public.acknowledge_current_staff_maintenance(%L,ARRAY[]::text[],NULL)',prefix||'-main'),'42501');
    PERFORM pg_temp.expect_staff_state_error(format('SELECT public.set_current_staff_maintenance_due_date(%L,NULL,2)',prefix||'-main'),'42501');
  END LOOP;
  PERFORM pg_temp.staff_state_sign_in('readonly');
  PERFORM public.current_staff_maintenance_queue();
  IF public.acknowledge_current_staff_maintenance(prefix||'-main',ARRAY[]::text[],current_setting('ux.staff_state.fresh_snapshot'))<>1 THEN
    RAISE EXCEPTION 'readonly_staff_cannot_acknowledge_own_view';
  END IF;
  PERFORM pg_temp.expect_staff_state_error(format('SELECT public.set_current_staff_maintenance_due_date(%L,NULL,2)',prefix||'-main'),'42501');
  PERFORM pg_temp.staff_state_sign_in('foreign');
  IF (public.current_staff_maintenance_queue(jsonb_build_object('requestId',prefix||'-main','status','all'))->>'total')::integer<>0 THEN RAISE EXCEPTION 'cross_org_queue_leak'; END IF;
  PERFORM pg_temp.expect_staff_state_error(format('SELECT public.acknowledge_current_staff_maintenance(%L,ARRAY[]::text[],NULL)',prefix||'-main'),'P0002');
  PERFORM pg_temp.expect_staff_state_error(format('SELECT public.set_current_staff_maintenance_due_date(%L,NULL,2)',prefix||'-main'),'P0002');
END;
$denied_users$;
DO $person_filter$
DECLARE prefix text := current_setting('ux.staff_state.prefix'); result jsonb;
BEGIN
  PERFORM pg_temp.staff_state_sign_in('a');
  PERFORM pg_temp.expect_staff_state_error(format('SELECT public.current_staff_maintenance_queue(jsonb_build_object(''personId'',%L))',prefix||'-resident'),'42501');
  PERFORM pg_temp.staff_state_sign_in('personreader');
  result := public.current_staff_maintenance_queue(jsonb_build_object('personId',prefix||'-resident','status','all'));
  IF (result->>'total')::integer<>56 THEN RAISE EXCEPTION 'authorized_person_filter_wrong'; END IF;
  PERFORM pg_temp.expect_staff_state_error(format('SELECT public.current_staff_maintenance_queue(jsonb_build_object(''personId'',%L))',prefix||'-foreign-person'),'42501');
  PERFORM pg_temp.expect_staff_state_error(format('SELECT public.current_staff_maintenance_queue(jsonb_build_object(''personId'',%L))',prefix||'-protected'),'42501');
  PERFORM pg_temp.staff_state_sign_in('fakeowner');
  PERFORM pg_temp.expect_staff_state_error(format('SELECT public.current_staff_maintenance_queue(jsonb_build_object(''personId'',%L))',prefix||'-protected'),'42501');
  PERFORM pg_temp.staff_state_sign_in('owner');
  result := public.current_staff_maintenance_queue(jsonb_build_object('personId',prefix||'-protected','status','all'));
  IF (result->>'total')::integer<>1 OR result#>>'{items,0,contactPhone}' IS NOT NULL THEN RAISE EXCEPTION 'protected_person_filter_not_masked'; END IF;
  PERFORM pg_temp.expect_staff_state_error('SELECT 1 FROM public."MaintenanceCommunicationRead"','42501');
END;
$person_filter$;
RESET ROLE;
DO $audit_and_grants$
DECLARE prefix text := current_setting('ux.staff_state.prefix'); role_name text; signature text;
BEGIN
  IF (SELECT count(*) FROM public."AuditEvent" WHERE "entityId"=prefix||'-protected' AND action='protected_person_view' AND "userId"=prefix||'-owner')<>1 THEN
    RAISE EXCEPTION 'protected_person_filter_audit_missing';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public."MaintenanceCommunicationRead"'::regclass) THEN RAISE EXCEPTION 'receipt_rls_missing'; END IF;
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF has_table_privilege(role_name,'public."MaintenanceCommunicationRead"','SELECT,INSERT,UPDATE,DELETE') THEN RAISE EXCEPTION 'raw_receipt_access_granted: %',role_name; END IF;
  END LOOP;
  FOREACH signature IN ARRAY ARRAY['public.current_staff_maintenance_queue(jsonb,integer,integer)','public.acknowledge_current_staff_maintenance(text,text[],text)','public.set_current_staff_maintenance_due_date(text,date,integer)'] LOOP
    IF NOT has_function_privilege('authenticated',signature,'EXECUTE') OR has_function_privilege('anon',signature,'EXECUTE') OR has_function_privilege('service_role',signature,'EXECUTE') THEN
      RAISE EXCEPTION 'maintenance_staff_rpc_grants_incorrect: %',signature;
    END IF;
  END LOOP;
END;
$audit_and_grants$;
SET LOCAL ROLE anon;
SELECT pg_temp.expect_staff_state_error('SELECT public.current_staff_maintenance_queue()','42501');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT pg_temp.expect_staff_state_error('SELECT public.current_staff_maintenance_queue()','42501');
RESET ROLE;
-- K100. These cases are extra fixtures inside the same rollback boundary.
UPDATE public."MaintenanceRequest" SET "personId"=current_setting('ux.staff_state.prefix')||'-resident'
  WHERE id IN (current_setting('ux.staff_state.prefix')||'-due-closed', current_setting('ux.staff_state.prefix')||'-due-rejected');
-- A property-only assignment never confers organization-wide maintenance rights.
INSERT INTO public."UserRole" ("userId","roleId","propertyId")
  SELECT current_setting('ux.staff_state.prefix')||'-b',id,current_setting('ux.staff_state.prefix')||'-property'
  FROM public."Role" WHERE slug='property-manager' AND "organizationId" IS NULL AND "isSystem";
SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claim.role','service_role',true),set_config('request.jwt.claims','{"role":"service_role"}',true);
DO $unstaffed$
DECLARE prefix text := current_setting('ux.staff_state.prefix');
BEGIN
  PERFORM pg_temp.expect_staff_state_error(format('SELECT public.add_shared_maintenance_reply_once(%L,%L,%L,%L,%L,%L,%L,true)',
    prefix,prefix||'-due-closed',prefix||'-tenant',prefix||'-resident','Fixture','No manager',gen_random_uuid()::text),'PT409');
  IF EXISTS(SELECT 1 FROM public."MaintenanceComment" WHERE "requestId"=prefix||'-due-closed') THEN RAISE EXCEPTION 'partial_unstaffed_request'; END IF;
END;
$unstaffed$;
RESET ROLE;
INSERT INTO public."UserRole" ("userId","roleId")
  SELECT current_setting('ux.staff_state.prefix')||'-a',id
  FROM public."Role" WHERE slug='property-manager' AND "organizationId" IS NULL AND "isSystem";
SET LOCAL ROLE service_role;
DO $follow_up$
DECLARE
  prefix text := current_setting('ux.staff_state.prefix');
  req text;
  operation text;
BEGIN
  FOREACH req IN ARRAY ARRAY[prefix||'-due-closed',prefix||'-due-rejected'] LOOP
    PERFORM public.add_shared_maintenance_reply_once(prefix,req,prefix||'-tenant',prefix||'-resident','Fixture','Tack',gen_random_uuid()::text);
    IF EXISTS (SELECT 1 FROM public."MaintenanceRequest" WHERE id=req AND "followUpRequestedAt" IS NOT NULL)
      THEN RAISE EXCEPTION 'thanks_created_task'; END IF;
    operation := gen_random_uuid()::text;
    FOR i IN 1..2 LOOP
      PERFORM public.add_shared_maintenance_reply_once(prefix,req,prefix||'-tenant',prefix||'-resident','Fixture','Problemet kvarstår',operation,true);
    END LOOP;
    IF (SELECT count(*) FROM public."MaintenanceComment" WHERE "requestId"=req AND body='Problemet kvarstår') <> 1
      OR EXISTS(SELECT 1 FROM public."WorkOrder" WHERE "requestId"=req) THEN RAISE EXCEPTION 'follow_up_duplicate_or_order'; END IF;
  END LOOP;
  PERFORM pg_temp.expect_staff_state_error(format('SELECT public.add_shared_maintenance_reply_once(%L,%L,%L,%L,%L,%L,%L,true)',
    prefix,prefix||'-main',prefix||'-tenant',prefix||'-resident','Fixture','Open',gen_random_uuid()::text),'PT409');
  PERFORM pg_temp.expect_staff_state_error(format('SELECT public.add_shared_maintenance_reply_once(%L,%L,%L,%L,%L,%L,%L,true)',
    prefix,prefix||'-protected-case',prefix||'-tenant',prefix||'-resident','Fixture','Foreign',gen_random_uuid()::text),'P0002');
END;
$follow_up$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT pg_temp.staff_state_sign_in('b');
SELECT pg_temp.expect_staff_state_error('SELECT public.current_staff_maintenance_queue(''{"status":"follow_up"}'')','42501');
SELECT pg_temp.staff_state_sign_in('a');
DO $queue$
DECLARE
  result jsonb := public.current_staff_maintenance_queue('{"status":"follow_up"}',0,1);
  req text := result#>>'{items,0,id}';
BEGIN
  IF result->>'total' IS DISTINCT FROM '2' OR result#>>'{items,0,followUpRequestedAt}' IS NULL THEN RAISE EXCEPTION 'missing_follow_up'; END IF;
  PERFORM public.acknowledge_current_staff_maintenance(req,ARRAY[]::text[],result#>>'{items,0,initialSnapshot}');
  IF public.current_staff_maintenance_queue('{"status":"follow_up"}')->>'total' IS DISTINCT FROM '2' THEN RAISE EXCEPTION 'reading_closed_task'; END IF;
END;
$queue$;
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claim.role','service_role',true),set_config('request.jwt.claims','{"role":"service_role"}',true);
DO $ownership$
DECLARE prefix text := current_setting('ux.staff_state.prefix');
BEGIN
  PERFORM pg_temp.expect_staff_state_error(format('SELECT public.change_maintenance_status(%L,%L,''CLOSED'',''REOPENED'',''Review'',%L,true)',
    prefix,prefix||'-due-closed',prefix||'-b'),'42501');
  PERFORM public.change_maintenance_status(prefix,prefix||'-due-closed','CLOSED','REOPENED','Review',prefix||'-a',true);
END;
$ownership$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT pg_temp.staff_state_sign_in('a');
DO $handled$
BEGIN
  IF public.current_staff_maintenance_queue('{"status":"follow_up"}')->>'total' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'stale_follow_up'; END IF;
END;
$handled$;
RESET ROLE;
ROLLBACK;
