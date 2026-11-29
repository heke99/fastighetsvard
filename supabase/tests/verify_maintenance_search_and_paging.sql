BEGIN;
DO $fixture$
DECLARE prefix text := gen_random_uuid()::text; actor_auth uuid := gen_random_uuid();
BEGIN
  INSERT INTO public."Organization"(id,name,"legalName") VALUES(prefix,'Maintenance search fixture','Fixture AB'),(prefix||'-foreign','Foreign fixture','Foreign AB');
  INSERT INTO public."Brand"("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES
    (prefix,'Fixture',prefix,'Fixture AB',true),(prefix||'-foreign','Foreign',prefix||'-foreign','Foreign AB',true);
  INSERT INTO auth.users(id,email) VALUES(actor_auth,prefix||'@example.invalid');
  INSERT INTO public."User"(id,"authUserId","organizationId",email,"isActive") VALUES(prefix||'-actor',actor_auth,prefix,prefix||'@example.invalid',true);
  INSERT INTO public."Role"(id,"organizationId",name,slug,"isSystem") VALUES(prefix||'-role',prefix,'Search fixture',prefix||'-role',false);
  INSERT INTO public."RolePermission"("roleId",permission) VALUES(prefix||'-role','maintenance:read');
  INSERT INTO public."UserRole"("userId","roleId") VALUES(prefix||'-actor',prefix||'-role');
  INSERT INTO public."Person"(id,"organizationId","firstName","lastName","protectedIdentity") VALUES
    (prefix||'-person',prefix,'Searchable','Resident',false),(prefix||'-protected',prefix,'Secretname','Protected',true),
    (prefix||'-foreign-person',prefix||'-foreign','Foreignname','Resident',false);
  INSERT INTO public."Property"(id,"organizationId",name,address,city) VALUES
    (prefix||'-property',prefix,'Main fixture','Addressneedle 9','Fixturetown'),
    (prefix||'-bulk',prefix,'Bulk fixture','Other road','Fixturetown'),
    (prefix||'-foreign-property',prefix||'-foreign','Foreign fixture','Foreignaddress 1','Othercity');
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,address,city)
    VALUES(prefix||'-unit',prefix,prefix||'-property','Needle77','APARTMENT','Unitaddress 9','Fixturetown');
  INSERT INTO public."MaintenanceRequest"(id,"organizationId","propertyId","unitId","personId","requestNumber",title,description,category,priority,"isEmergency","createdAt") VALUES
    (prefix||'-oldest',prefix,prefix||'-property',prefix||'-unit',prefix||'-person',1,'First ordinary','Details','Övrigt','NORMAL',false,CURRENT_TIMESTAMP-interval '10 days'),
    (prefix||'-newest',prefix,prefix||'-property',prefix||'-unit',prefix||'-protected',2,'Latest ordinary','Details','Övrigt','NORMAL',false,CURRENT_TIMESTAMP-interval '1 hour'),
    (prefix||'-emergency',prefix,prefix||'-property',prefix||'-unit',NULL,3,'Emergency case','Details','VVS','HIGH',true,CURRENT_TIMESTAMP-interval '5 days'),
    (prefix||'-urgent',prefix,prefix||'-property',prefix||'-unit',NULL,4,'Urgent priority','Details','El','URGENT',false,CURRENT_TIMESTAMP-interval '7 days'),
    (prefix||'-foreign-request',prefix||'-foreign',prefix||'-foreign-property',NULL,prefix||'-foreign-person',1,'Foreign case','Details','Övrigt','NORMAL',false,CURRENT_TIMESTAMP);
  INSERT INTO public."MaintenanceRequest"(id,"organizationId","propertyId","requestNumber",title,description,category,priority,"createdAt")
    SELECT prefix||'-batch-'||number,prefix,prefix||'-bulk',1000+number,'Batch fixture '||number,'Details','Övrigt','NORMAL',CURRENT_TIMESTAMP-interval '30 days' FROM generate_series(1,105) number;
  PERFORM set_config('ux.maintenance_search_fixture',prefix,true);
  PERFORM set_config('ux.maintenance_search_auth',actor_auth::text,true);
END;
$fixture$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('ux.maintenance_search_auth'))::text,true);
DO $test$
DECLARE prefix text := current_setting('ux.maintenance_search_fixture'); result jsonb; query text;
BEGIN
  FOREACH query IN ARRAY ARRAY['Addressneedle','Unitaddress','Needle77'] LOOP
    result := public.current_staff_maintenance_queue(jsonb_build_object('search',query),0,100);
    IF (result->>'total')::integer <> 4 THEN RAISE EXCEPTION 'address_or_unit_search_failed: %',query; END IF;
  END LOOP;
  result := public.current_staff_maintenance_queue('{"search":"Searchable Resident"}',0,50);
  IF (result->>'total')::integer <> 1 OR result->'items'->0->>'id' <> prefix||'-oldest' THEN RAISE EXCEPTION 'tenant_search_failed'; END IF;
  FOREACH query IN ARRAY ARRAY['Secretname','Foreignname','Foreignaddress'] LOOP
    result := public.current_staff_maintenance_queue(jsonb_build_object('search',query),0,50);
    IF (result->>'total')::integer <> 0 THEN RAISE EXCEPTION 'search_disclosed_ineligible_identity: %',query; END IF;
  END LOOP;
  result := public.current_staff_maintenance_queue(jsonb_build_object('propertyId',prefix||'-property','sort','urgent'),0,100);
  IF result->'items'->0->>'id' <> prefix||'-emergency' OR result->'items'->1->>'id' <> prefix||'-urgent' THEN RAISE EXCEPTION 'urgent_sort_failed'; END IF;
  result := public.current_staff_maintenance_queue(jsonb_build_object('propertyId',prefix||'-property','sort','oldest'),0,100);
  IF result->'items'->0->>'id' <> prefix||'-oldest' THEN RAISE EXCEPTION 'oldest_sort_failed'; END IF;
  result := public.current_staff_maintenance_queue(jsonb_build_object('propertyId',prefix||'-property','sort','newest'),0,100);
  IF result->'items'->0->>'id' <> prefix||'-newest' THEN RAISE EXCEPTION 'newest_sort_failed'; END IF;
  result := public.current_staff_maintenance_queue(jsonb_build_object('propertyId',prefix||'-property','oldest',true),0,100);
  IF result->'items'->0->>'id' <> prefix||'-emergency' OR result->'items'->1->>'id' <> prefix||'-oldest' THEN RAISE EXCEPTION 'legacy_oldest_lost_emergency_priority'; END IF;
  result := public.current_staff_maintenance_queue(jsonb_build_object('propertyId',prefix||'-property','oldest',false),0,100);
  IF result->'items'->0->>'id' <> prefix||'-emergency' OR result->'items'->1->>'id' <> prefix||'-newest' THEN RAISE EXCEPTION 'legacy_newest_lost_emergency_priority'; END IF;
  result := public.current_staff_maintenance_queue(jsonb_build_object('propertyId',prefix||'-property','oldest',true,'sort','newest'),0,100);
  IF result->'items'->0->>'id' <> prefix||'-newest' THEN RAISE EXCEPTION 'explicit_sort_did_not_override_legacy_boolean'; END IF;
  result := public.current_staff_maintenance_queue('{"search":"Batch fixture"}',0,100);
  IF (result->>'total')::integer <> 105 OR jsonb_array_length(result->'items') <> 100 THEN RAISE EXCEPTION 'hundred_page_size_failed'; END IF;
  result := public.current_staff_maintenance_queue('{"search":"Batch fixture"}',100,100);
  IF (result->>'total')::integer <> 105 OR jsonb_array_length(result->'items') <> 5 THEN RAISE EXCEPTION 'search_second_page_failed'; END IF;
  BEGIN PERFORM public.current_staff_maintenance_queue('{}',0,101); RAISE EXCEPTION 'unbounded_limit_accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END;
$test$;
RESET ROLE;
DO $no_read_side_effect$
BEGIN
  IF EXISTS (SELECT 1 FROM public."MaintenanceCommunicationRead" WHERE "userId"=current_setting('ux.maintenance_search_fixture')||'-actor') THEN RAISE EXCEPTION 'queue_read_acknowledged_messages'; END IF;
END;
$no_read_side_effect$;
ROLLBACK;
