-- K75 and K89, based on verify_uiux_portal_completion.sql. No browser assertions.
BEGIN;
DO $test$
DECLARE
  prefix text := gen_random_uuid()::text;
  own_auth uuid := gen_random_uuid(); other_auth uuid := gen_random_uuid(); contractor_auth uuid := gen_random_uuid();
  old_id text := md5(prefix||'a')||md5(prefix||'a2'); next_id text := md5(prefix||'b')||md5(prefix||'b2'); collision_id text := md5(prefix||'c')||md5(prefix||'c2'); foreign_id text := md5(prefix||'d')||md5(prefix||'d2');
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
  INSERT INTO public."SavedSearch" (id,"organizationId","personId",name,criteria,"createdAt","updatedAt") VALUES
    (old_id,prefix,prefix || '-own','Old name','{"basePath":"/lediga-bostader","city":"Vadstena","rentMax":"8000","elevator":"1"}',TIMESTAMP '2026-01-01',TIMESTAMP '2026-01-01'),
    (collision_id,prefix,prefix || '-own','Existing','{"basePath":"/lediga-bostader","city":"C"}',TIMESTAMP '2026-01-01',TIMESTAMP '2026-01-01'),
    (foreign_id,prefix,prefix || '-other','Other person','{"basePath":"/lediga-bostader","city":"D"}',TIMESTAMP '2026-01-01',TIMESTAMP '2026-01-01');
  SELECT "updatedAt" INTO before_time FROM public."SavedSearch" WHERE id = old_id;
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claim.sub',own_auth::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',own_auth)::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  result := public.update_my_saved_search(old_id,next_id,'Updated name','{"basePath":"/lediga-bostader","city":"Vadstena","rentMax":"6800","elevator":"1"}',before_time);
  replay := public.update_my_saved_search(old_id,next_id,'Updated name','{"basePath":"/lediga-bostader","city":"Vadstena","rentMax":"6800","elevator":"1"}',before_time);
  IF result IS DISTINCT FROM replay OR result->>'id' <> next_id OR EXISTS(SELECT 1 FROM public."SavedSearch" WHERE id = old_id)
    OR NOT EXISTS(SELECT 1 FROM public."SavedSearch" WHERE id = next_id AND name = 'Updated name' AND "createdAt" = TIMESTAMP '2026-01-01' AND criteria->>'rentMax' = '6800' AND criteria->>'elevator'='1' AND criteria->>'city'='Vadstena' AND NOT "emailAlerts") THEN
    RAISE EXCEPTION 'saved_search_edit_not_atomic_or_replayable';
  END IF;
  result := public.update_my_saved_search(next_id,old_id,'Old name','{"basePath":"/lediga-bostader","city":"Vadstena","rentMax":"8000","elevator":"1"}',(result->>'updatedAt')::timestamp);
  IF NOT EXISTS(SELECT FROM public."SavedSearch" WHERE id=old_id AND criteria->>'rentMax'='8000' AND NOT "emailAlerts")
      OR EXISTS(SELECT FROM public."SavedSearch" WHERE id=next_id) THEN RAISE EXCEPTION 'restoration failed'; END IF;
  RESET ROLE;
  INSERT INTO public."WorkOrder" (id,"organizationId","supplierId","orderNumber",status,title,description,"scheduledAt")
  SELECT prefix||'-o'||m,prefix,prefix||'-supplier',m,'BOOKED','Test','Test',make_timestamp(2026,m,15,12,0,0) FROM generate_series(10,12) m;
  INSERT INTO public."WorkOrder" (id,"organizationId","supplierId","orderNumber",status,title,description,"scheduledAt")
  VALUES(prefix||'-other',prefix,prefix||'-other-supplier',13,'BOOKED','Test','Test',timestamp '2026-12-15 12:00');
  PERFORM set_config('request.jwt.claim.sub',contractor_auth::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',contractor_auth)::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  FOR m IN 10..12 LOOP
    result:=public.current_contractor_work_order_calendar(make_date(2026,m,1),make_date(2026,m,15),0,50);
    IF result->>'total' IS DISTINCT FROM '1' OR result#>>'{items,0,id}' IS DISTINCT FROM prefix||'-o'||m
       OR result->'days'->>to_char(make_date(2026,m,15),'YYYY-MM-DD') IS DISTINCT FROM '1'
       THEN RAISE EXCEPTION 'wrong month or supplier'; END IF;
  END LOOP;
  RESET ROLE;
  IF EXISTS(SELECT FROM public."OutboxEvent" WHERE "organizationId"=prefix) THEN RAISE EXCEPTION 'outbox'; END IF;
END;
$test$;
ROLLBACK;
