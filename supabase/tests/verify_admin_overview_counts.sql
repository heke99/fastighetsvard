BEGIN;
DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  other_org text := gen_random_uuid()::text;
  actor text := gen_random_uuid()::text;
  auth_id uuid := gen_random_uuid();
  role_id text := gen_random_uuid()::text;
  property_id text := gen_random_uuid()::text;
  other_property text := gen_random_uuid()::text;
  at_time timestamptz := '2026-03-28 23:30:00+00';
  result jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  INSERT INTO public."Organization"(id,name,"legalName") VALUES
    (org,'Counts','Counts AB'),(other_org,'Other counts','Other counts AB');
  INSERT INTO public."Brand"("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES
    (org,'Counts',org,'Counts AB',true),(other_org,'Other counts',other_org,'Other counts AB',true);
  INSERT INTO auth.users(id,email) VALUES(auth_id,actor||'@example.invalid');
  INSERT INTO public."User"(id,"authUserId","organizationId",email) VALUES(actor,auth_id,org,actor||'@example.invalid');
  INSERT INTO public."Role"(id,"organizationId",name,slug) VALUES(role_id,org,'Counts test','counts-test');
  INSERT INTO public."RolePermission"("roleId",permission) VALUES(role_id,'units:*');
  INSERT INTO public."Property"(id,"organizationId",name,address,city) VALUES
    (property_id,org,'Property','Synthetic','Teststad'),(other_property,other_org,'Other','Synthetic','Teststad');
  INSERT INTO public."UserRole"("userId","roleId","propertyId") VALUES(actor,role_id,property_id);
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,status,address,city,rent)
    SELECT org||n,org,property_id,n::text,'APARTMENT',s::public."UnitStatus",'Test','Teststad',7500
    FROM (VALUES (1,'RENTED'),(2,'RENTED'),(3,'UPCOMING'),(4,'FOR_SALE'),(5,'BIDDING')) AS fixture(n,s);
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,status,address,city,rent)
    VALUES(other_org,other_org,other_property,'Other','APARTMENT','RENTED','Test','Teststad',7500);
  INSERT INTO public."Contract"(id,"organizationId","unitId","contractNumber",status,"startDate",rent)
    SELECT actor||n,org,org||n,actor||n,'ACTIVE',day::timestamp,7500
    FROM (VALUES (1,'2026-03-28'),(2,'2026-03-29'),(3,'2026-04-28 23:59'),(4,'2026-04-29')) AS fixture(n,day);
  INSERT INTO public."MoveInCase"("organizationId","contractId","unitId",status,"scheduledAt","meetingPlace","nextStep")
    VALUES (org,actor||1,org||1,'IN_PROGRESS',at_time-interval '1 second','Test','Keys'),
           (org,actor||2,org||2,'PENDING',NULL,NULL,NULL),
           (org,actor||3,org||3,'PENDING',at_time,'Test','Keys'),
           (org,actor||4,org||4,'PENDING',at_time+interval '1 second','Test','Keys');

  SET LOCAL ROLE service_role;
  BEGIN
    PERFORM public.admin_overview_counts(other_org,actor,at_time);
    RAISE EXCEPTION 'cross-organization read';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF public.admin_overview_counts(org,actor,at_time) IS DISTINCT FROM '{}'::jsonb THEN
    RAISE EXCEPTION 'property assignment exposed global counts';
  END IF;
  RESET ROLE;
  UPDATE public."UserRole" SET "propertyId"=NULL WHERE "userId"=actor;
  SET LOCAL ROLE service_role;
  result := public.admin_overview_counts(org,actor,at_time);
  IF result IS DISTINCT FROM '{"totalUnits":5,"rentedUnits":2,"upcomingUnits":1,"forSaleUnits":2}'::jsonb THEN
    RAISE EXCEPTION 'unit filters or partial permissions changed: %', result;
  END IF;
  RESET ROLE;
  INSERT INTO public."RolePermission"("roleId",permission) VALUES(role_id,'*');
  SET LOCAL ROLE service_role;
  result := public.admin_overview_counts(org,actor,at_time);
  IF result IS DISTINCT FROM '{
    "totalUnits":5,"rentedUnits":2,"upcomingUnits":1,"forSaleUnits":2,
    "publishedListings":0,"activeApplications":0,"contractsAwaitingSignature":0,
    "overdueInvoices":0,"activeMaintenanceRequests":0,"urgentWorkOrders":0,
    "upcomingMoveIns":2,"startedMoveIns":1,"missedMoveIns":1,"unbookedMoveIns":1,
    "upcomingMoveOuts":0,"failedWebhooks":0,"pendingReviewItems":0,"failedSyncJobs":0
  }'::jsonb THEN RAISE EXCEPTION 'dashboard counts changed: %', result; END IF;
  RESET ROLE;
END;
$test$;
ROLLBACK;
