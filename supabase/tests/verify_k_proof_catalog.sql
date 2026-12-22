-- K70, K118 data: compare the admin and portal status sets with the DB count across all status values.
BEGIN;
SET LOCAL lock_timeout='2s';
DO $test$
DECLARE
 org text:=gen_random_uuid()::text;
 actor uuid:=gen_random_uuid();
 ongoing public."ApplicationStatus"[]:=ARRAY['DRAFT','SUBMITTED','RECEIVED','UNDER_REVIEW','NEEDS_SUPPLEMENT','QUALIFIED','VIEWING_OFFERED','VIEWING_BOOKED','OFFER_SENT','ACCEPTED','CONTRACT_SENT']::public."ApplicationStatus"[];
 finished public."ApplicationStatus"[]:=ARRAY['NOT_QUALIFIED','DECLINED','CONTRACT_SIGNED','CLOSED','WITHDRAWN']::public."ApplicationStatus"[];
 states public."ApplicationStatus"[]:=enum_range(NULL::public."ApplicationStatus");
 page_one jsonb;
 page_two jsonb;
 closed jsonb;
BEGIN
 INSERT INTO public."Organization"(id,name,"legalName") VALUES(org,'QA','QA');
 INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES(org,'QA',org,'QA',true);
 INSERT INTO public."Property" (id,"organizationId",name,address,city) VALUES(org,org,'QA','QA','QA');
 INSERT INTO auth.users (id,email) VALUES(actor,org||'@example.invalid');
 INSERT INTO public."Person" (id,"organizationId","firstName","lastName") VALUES(org,org,'Test','Catalog');
 INSERT INTO public."User" (id,"authUserId","organizationId","personId",email,"isActive") VALUES(org,actor,org,org,org||'@example.invalid',true);
 IF cardinality(states)<>16 OR EXISTS (SELECT FROM unnest(states) s WHERE (s=ANY(ongoing))=(s=ANY(finished)) OR public.rental_application_is_pending(s) IS DISTINCT FROM (s=ANY(ongoing)))
 THEN RAISE EXCEPTION 'K70 status mismatch'; END IF;
 INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,status,address,city,rent)
    SELECT org||i,org,org,i::text,'APARTMENT','PUBLISHED','QA','QA',5000 FROM generate_series(1,57) i;
 INSERT INTO public."Listing" (id,"organizationId","unitId",title,slug,description,category,status,rent)
    SELECT org||i,org,org||i,'QA',org||i,'QA','RENTAL','PUBLISHED',5000 FROM generate_series(1,57) i;
 INSERT INTO public."Application" (id,"organizationId","listingId",status)
    SELECT org||i,org,org||i,coalesce(states[i],'UNDER_REVIEW'::public."ApplicationStatus") FROM generate_series(1,57) i;
 INSERT INTO public."ApplicationMember" ("applicationId","personId",role)
    SELECT org||i,org,'MAIN_APPLICANT' FROM generate_series(1,57) i;
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',actor)::text,true);
 SET LOCAL ROLE authenticated;
 page_one:=public.current_person_application_catalog_page(ongoing,0,50);
 page_two:=public.current_person_application_catalog_page(ongoing,50,50);
 closed:=public.current_person_application_catalog_page(finished,0,50);
 IF (page_one->>'total')::int IS DISTINCT FROM 52 OR (page_two->>'total')::int IS DISTINCT FROM 52
   OR (closed->>'total')::int IS DISTINCT FROM 5 OR public.current_person_active_application_count() IS DISTINCT FROM 52
   OR jsonb_array_length(page_one->'items')<>50 OR jsonb_array_length(page_two->'items')<>2
   OR (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements((page_one->'items')||(page_two->'items')||(closed->'items')))<>57
   OR (SELECT count(*) FROM jsonb_array_elements(closed->'items') WHERE value->>'status' IN ('NOT_QUALIFIED','CONTRACT_SIGNED'))<>2
   THEN RAISE EXCEPTION 'K70 conflicting counts'; END IF;
 IF EXISTS (SELECT FROM jsonb_array_elements(page_two->'items') entry WHERE public.current_person_application_detail(entry->>'id')->>'id' IS DISTINCT FROM entry->>'id')
   OR public.current_person_application_catalog_page(ongoing,50,50) IS DISTINCT FROM page_two THEN RAISE EXCEPTION 'K118 unstable detail'; END IF;
 RESET ROLE;
END;
$test$;
ROLLBACK;
