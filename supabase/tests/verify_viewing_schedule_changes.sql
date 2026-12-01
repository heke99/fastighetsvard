BEGIN;
DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  actor_auth uuid := gen_random_uuid();
  view_id text := org||'-view';
  relocation_at timestamp(3) := (CURRENT_TIMESTAMP + interval '2 days')::timestamp(3);
  operation_id text := gen_random_uuid()::text;
  receipt jsonb;
  cancel_id text := gen_random_uuid()::text;
BEGIN
  INSERT INTO public."Organization" (id,name,"legalName") VALUES (org,'Test','Test AB');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES(org,'Test',org,'Test AB',true);
  INSERT INTO public."Property"(id,"organizationId",name,address,city) VALUES (org||'-p',org,'Test','Testgatan','Teststad'),(org||'-q',org,'Other','Testgatan','Teststad');
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,status,address,city,rent)
    VALUES (org||'-u',org,org||'-p','1','OFFICE','PUBLISHED','Testgatan','Teststad',5000);
  INSERT INTO public."Listing"(id,"organizationId","unitId",title,slug,description,category,status,rent)
    VALUES(org||'-l',org,org||'-u','Test',org||'-l','Synthetic','COMMERCIAL','PUBLISHED',5000);
  INSERT INTO public."Person"(id,"organizationId","firstName","lastName") VALUES (org||'-a',org,'First','Tenant'),(org||'-b',org,'Next','Tenant');
  INSERT INTO auth.users (id,email) VALUES (actor_auth,org||'@example.test');
  INSERT INTO public."User"(id,"organizationId","authUserId",email,"isActive","emailVerifiedAt")
    VALUES(org||'-staff',org,actor_auth,org||'@example.test',true,CURRENT_TIMESTAMP);
  INSERT INTO public."Role"(id,"organizationId",name,slug) VALUES(org||'-role',org,'Scoped admin',org||'-role');
  INSERT INTO public."RolePermission"("roleId",permission) VALUES(org||'-role','listings:update');
  INSERT INTO public."UserRole"("userId","roleId","propertyId") VALUES(org||'-staff',org||'-role',org||'-q');
  INSERT INTO public."Viewing"(id,"organizationId","listingId","startsAt","endsAt","maxAttendees")
    VALUES(view_id,org,org||'-l',CURRENT_TIMESTAMP+interval '1 day',CURRENT_TIMESTAMP+interval '25 hours',1);
  INSERT INTO public."ViewingAttendee"(id,"viewingId","personId",status) VALUES
    (org||'-booked',view_id,org||'-a','BOOKED'),(org||'-wait',view_id,org||'-b','WAITLISTED');

  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',actor_auth)::text,true);
  BEGIN
    PERFORM public.change_listing_viewing_schedule(view_id,org||'-l',0,operation_id,'reschedule','Test',relocation_at,relocation_at+interval '1 hour','Porten');
    RAISE EXCEPTION 'out_of_scope_update';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'RESET ROLE';
  UPDATE public."UserRole" SET "propertyId"=org||'-p' WHERE "userId"=org||'-staff';

  EXECUTE 'SET LOCAL ROLE authenticated';
  receipt := public.change_listing_viewing_schedule(view_id,org||'-l',0,operation_id,'reschedule','Test',relocation_at,relocation_at+interval '1 hour','Porten');
  IF receipt IS DISTINCT FROM public.change_listing_viewing_schedule(view_id,org||'-l',0,operation_id,'reschedule','Test',relocation_at,relocation_at+interval '1 hour','Porten') THEN
    RAISE EXCEPTION 'reschedule_receipt_missing'; END IF;
  EXECUTE 'RESET ROLE';
  IF (SELECT "startsAt" FROM public."Viewing" WHERE id=view_id) <> relocation_at
    OR (SELECT status FROM public."ViewingAttendee" WHERE id=org||'-booked') <> 'BOOKED'
    OR (SELECT status FROM public."ViewingAttendee" WHERE id=org||'-wait') <> 'WAITLISTED'
    OR (SELECT count(*) FROM public."OutboxEvent" WHERE "organizationId"=org AND payload->>'kind'='viewing_updated') <> 2 THEN
    RAISE EXCEPTION 'reschedule_scope_or_notice_incorrect'; END IF;

  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    PERFORM public.change_listing_viewing_schedule(view_id,org||'-l',0,cancel_id,'cancel','Test',NULL,NULL,NULL);
    RAISE EXCEPTION 'unreviewed_schedule_cancelled';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  receipt := public.change_listing_viewing_schedule(view_id,org||'-l',1,cancel_id,'cancel','Test',NULL,NULL,NULL);
  IF receipt IS DISTINCT FROM public.change_listing_viewing_schedule(view_id,org||'-l',1,cancel_id,'cancel','Test',NULL,NULL,NULL)
    THEN RAISE EXCEPTION 'cancel_receipt_missing'; END IF;
  EXECUTE 'RESET ROLE';
  IF (SELECT count(*) FROM public."ViewingAttendee" WHERE "viewingId"=view_id AND status='CANCELLED') <> 2
    OR (SELECT count(*) FROM public."Notification" WHERE "organizationId"=org AND "eventType"='viewing_cancelled') <> 2
    OR (SELECT count(*) FROM public."OutboxEvent" WHERE "organizationId"=org AND payload->>'kind'='viewing_cancelled') <> 2
    OR NOT EXISTS(SELECT 1 FROM public.published_listing_catalog WHERE id=org||'-l' AND jsonb_array_length(viewings)=0) THEN
    RAISE EXCEPTION 'cancel_incomplete'; END IF;
  EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  BEGIN
    PERFORM public.create_viewing_booking(view_id,org||'-a');
    RAISE EXCEPTION 'cancelled_viewing_is_bookable';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'viewing_closed' THEN RAISE; END IF; END;
  EXECUTE 'RESET ROLE';
END
$test$;
ROLLBACK;
