-- K98, K116 and K17. One staff fixture, one synthetic person, two existing leases, one accepted offer.
BEGIN;
SET LOCAL lock_timeout='2s';
DO $test$
DECLARE
 org text:=gen_random_uuid()::text;
 actor text:=org||'-staff';
 staff_auth uuid:=gen_random_uuid();
 person text:=org||'-person';
 today date:=(CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date;
 month0 timestamp:=date_trunc('month',today::timestamp);
 app_id text;
 incoming text;
 proposal text;
 transfer_id text;
 transfer_item jsonb;
 receipt jsonb;
 minimum_date timestamp;
 months integer;
 move_id text;
 draft_v1 timestamp;
 draft_v2 timestamp;
 slot1 timestamptz:=(month0+interval '2 months 1 day 10 hours') AT TIME ZONE 'Europe/Stockholm';
 slot2 timestamptz:=slot1+interval '1 day';
BEGIN
 PERFORM set_config('request.jwt.claim.role','service_role',true);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 INSERT INTO public."Organization" (id,name,"legalName") VALUES(org,'Test','Test');
 INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES(org,'Test',org,'Test',true);
 INSERT INTO public."Property" (id,"organizationId",name,address,city,"publiclyListed") VALUES(org,org,'Test','Test','Test',true);
 INSERT INTO auth.users (id,email) VALUES(staff_auth,actor||'@example.invalid');
 INSERT INTO public."User" (id,"authUserId","organizationId",email,"isActive") VALUES(actor,staff_auth,org,actor||'@example.invalid',true);
 INSERT INTO public."Role" (id,"organizationId",name,slug) VALUES(actor,org,'Test','qa-handler');
 INSERT INTO public."RolePermission" ("roleId",permission) VALUES(actor,'contracts:read'),(actor,'contracts:update');
 INSERT INTO public."UserRole" ("userId","roleId") VALUES(actor,actor);
 INSERT INTO public."Person" (id,"organizationId","firstName","lastName") VALUES(person,org,'Test','Transfer');
 INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,status,address,city,rent)
    SELECT org||i,org,org,i::text,'APARTMENT','RENTED','Test','Test',5000 FROM unnest(ARRAY[1,4]) i;
 INSERT INTO public."Contract" (id,"organizationId","unitId","contractNumber",status,"startDate",rent,"noticePeriodMonths")
    SELECT org||i,org,org||i,'old-'||i,'ACTIVE',today-40,5000,i FROM unnest(ARRAY[1,4]) i;
 INSERT INTO public."ContractParty" ("contractId","personId",role) VALUES(org||1,person,'TENANT'),(org||4,person,'CO_TENANT');
 INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,status,address,city,rent)
    VALUES(org,org,org,'3','APARTMENT','PUBLISHED','Test','Test',6000);
 INSERT INTO public."Listing" (id,"organizationId","unitId",title,slug,description,category,status,rent,"moveInDate")
    VALUES(org,org,org,'Test',org,'Test','RENTAL','PUBLISHED',6000,month0+interval '2 months');
 app_id:=public.submit_rental_application(org,person,jsonb_build_object('employment','Arbete','monthlyIncome',25000,
   'consentVersion','privacy-notice-ack-v1','consentTextHash',repeat('a',64),'isInternalTransfer',true),org,org)->>'applicationId';
 UPDATE public."Application" SET status='UNDER_REVIEW' WHERE id=app_id;
 proposal:=public.send_rental_offer(app_id,(CURRENT_TIMESTAMP+interval '1 day')::timestamp)->>'offerId';
 incoming:=public.accept_rental_offer(proposal,person)->>'contractId';
 SELECT id INTO STRICT transfer_id FROM public."InternalTransferCase" WHERE "organizationId"=org AND "newContractId"=incoming;
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.jwt.claim.sub',staff_auth::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff_auth)::text,true);
 SELECT value INTO STRICT transfer_item FROM jsonb_array_elements(public.current_admin_internal_transfers()->'items') WHERE value->>'id'=transfer_id;
 IF transfer_item->>'status' IS DISTINCT FROM 'PENDING' OR transfer_item#>>'{newContract,id}' IS DISTINCT FROM incoming
    OR jsonb_array_length(transfer_item->'oldContractOptions')<>2 THEN RAISE EXCEPTION 'K17 pending case'; END IF;
 PERFORM public.run_admin_internal_transfer(transfer_id,'claim',1,NULL,NULL,NULL,'claim');
 FOREACH months IN ARRAY ARRAY[1,4] LOOP
    minimum_date:=month0+make_interval(months=>months+1)-interval '1 day';
    IF NOT EXISTS (SELECT FROM jsonb_array_elements(transfer_item->'oldContractOptions') entry
         WHERE entry->>'id'=org||months AND (entry->>'noticePeriodMonths')::integer=months
         AND (entry->>'earliestEndDate')::date=minimum_date::date) THEN RAISE EXCEPTION 'K116 wrong minimum'; END IF;
    BEGIN
      PERFORM public.run_admin_internal_transfer(transfer_id,'plan',CASE months WHEN 1 THEN 2 ELSE 3 END,
        org||months,minimum_date-interval '1 day',NULL,'early-'||months);
      RAISE EXCEPTION 'K116 too early';
    EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM<>'transfer_end_date_invalid' THEN RAISE; END IF; END;
    receipt:=public.run_admin_internal_transfer(transfer_id,'plan',CASE months WHEN 1 THEN 2 ELSE 3 END,
        org||months,minimum_date,NULL,'plan-'||months);
    IF receipt->>'oldContractId' IS DISTINCT FROM org||months OR (receipt->>'approvedEndDate')::timestamp IS DISTINCT FROM minimum_date THEN
      RAISE EXCEPTION 'K116 wrong approved date'; END IF;
 END LOOP;
 IF EXISTS(SELECT FROM public."Termination" WHERE "organizationId"=org) THEN RAISE EXCEPTION 'K116 planning ended lease'; END IF;
 UPDATE public."Contract" SET status='ACTIVE' WHERE id=incoming AND "organizationId"=org;
 -- Start one minute before transaction time, as updatedAt uses transaction-stable now().
 INSERT INTO public."MoveInCase" ("organizationId","contractId","unitId","createdAt","updatedAt")
    VALUES(org,incoming,org,now()-interval '1 minute',now()-interval '1 minute') RETURNING id,"updatedAt" INTO move_id,draft_v1;
 receipt:=public.confirm_move_in_plan(move_id,draft_v1,slot1,'Port A','Ring');
 SELECT "updatedAt" INTO STRICT draft_v2 FROM public."MoveInCase" WHERE id=move_id;
 IF draft_v1=draft_v2 THEN RAISE EXCEPTION 'K98 no version change'; END IF;
 BEGIN
   PERFORM public.confirm_move_in_plan(move_id,draft_v1,slot2,'Port B','Skriv');
   RAISE EXCEPTION 'K98 stale draft accepted';
 EXCEPTION WHEN SQLSTATE 'PT409' THEN IF SQLERRM<>'optimistic_lock_conflict' THEN RAISE; END IF; END;
 IF public.confirm_move_in_plan(move_id,draft_v1,slot1,'Port A','Ring') IS DISTINCT FROM receipt
  OR NOT EXISTS (SELECT FROM public."MoveInCase" WHERE id=move_id AND "updatedAt"=draft_v2 AND "scheduledAt"=slot1 AND "meetingPlace"='Port A' AND "nextStep"='Ring')
  OR (SELECT count(*) FROM public."AuditEvent" WHERE "organizationId"=org AND "entityId"=move_id AND action='move_in_plan_confirmed')<>1
 THEN RAISE EXCEPTION 'K98 replay mutated plan'; END IF;
 PERFORM public.confirm_move_in_plan(move_id,draft_v2,slot2,'Port B','Skriv');
 IF NOT EXISTS (SELECT FROM public."MoveInCase" WHERE id=move_id AND "scheduledAt"=slot2 AND "meetingPlace"='Port B')
 THEN RAISE EXCEPTION 'K98 refreshed draft not accepted'; END IF;
END;
$test$;
ROLLBACK;
