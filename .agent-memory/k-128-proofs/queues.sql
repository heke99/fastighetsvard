BEGIN;
SET LOCAL lock_timeout='2s';
DO $test$
DECLARE
 org text:=gen_random_uuid()::text;
 actor text:=org||'-staff';
 staff_auth uuid:=gen_random_uuid();
 today date:=(CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date;
 grouped record;
 new_total int;
 new_list text[];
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
 INSERT INTO public."RolePermission" ("roleId",permission) VALUES(actor,'workorders:read');
 INSERT INTO public."WorkOrder"(id,"organizationId","orderNumber",status,title,description,"invoiceReference")
 SELECT org||s::text,org,n,s,'Synthetic','Test',CASE WHEN s='INVOICED' THEN org END
 FROM unnest(enum_range(NULL::public."WorkOrderStatus")) WITH ORDINALITY AS t(s,n);
 INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,status,address,city,rent)
    SELECT org||i,org,org,i::text,'APARTMENT','RENTED','Test','Test',5000 FROM generate_series(1,8) i;
 INSERT INTO public."Contract" (id,"organizationId","unitId","contractNumber",status,"startDate",rent)
 SELECT org||i,org,org||i,'Test-'||i,'ACTIVE',today+delta,5000 FROM (VALUES(1,-1),(2,0),(3,1),(4,30),(5,31),(6,-2),(7,-3),(8,-4)) x(i,delta);
 INSERT INTO public."MoveInCase" ("organizationId","contractId","unitId",status,"scheduledAt","meetingPlace","nextStep")
 SELECT org,org||i,org||i,st,now()+delta*interval '1 day',CASE WHEN delta IS NOT NULL THEN 'Test' END,CASE WHEN delta IS NOT NULL THEN 'Test' END FROM (VALUES
 (1,'IN_PROGRESS',1),(2,'PENDING',-1),(3,'PENDING',NULL),(4,'IN_PROGRESS',31),(5,'PENDING',32),
 (6,'COMPLETED',-1),(7,'CANCELLED',NULL),(8,'PENDING',NULL)) x(i,st,delta);
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.jwt.claim.sub',staff_auth::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff_auth)::text,true);
 IF public.current_app_organization_id() IS DISTINCT FROM org OR public.app_has_permission('workorders:read') IS NOT TRUE OR
    public.app_has_permission('contracts:read') IS NOT TRUE THEN RAISE EXCEPTION 'fixture permissions'; END IF;
 RESET ROLE;
 SET LOCAL ROLE service_role;
 PERFORM set_config('request.jwt.claim.role','service_role',true);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 -- K72. SQL equivalent of the two service-role PostgREST requests. No rendering.
 SELECT count(*) INTO new_total FROM public."WorkOrder" WHERE "organizationId"=org AND status IN ('CREATED','OFFERED','ACCEPTED');
 SELECT array_agg(status::text ORDER BY status::text) INTO new_list FROM
   (SELECT status FROM public."WorkOrder" WHERE "organizationId"=org AND status IN ('CREATED','OFFERED','ACCEPTED') ORDER BY "orderNumber" LIMIT 50) rows;
 IF new_total<>3 OR new_list IS DISTINCT FROM ARRAY['ACCEPTED','CREATED','OFFERED'] THEN RAISE EXCEPTION 'new work order list'; END IF;
 -- K95. Compare contract-start, passed-appointment and missing-appointment sets independently.
 SELECT array_agg(c.id ORDER BY c.id) FILTER(WHERE c."startDate"<today) overdue,
   array_agg(c.id ORDER BY c.id) FILTER(WHERE m."scheduledAt"<now()) passed,
   array_agg(c.id ORDER BY c.id) FILTER(WHERE m."scheduledAt" IS NULL) unbooked,
   array_agg(c.id ORDER BY c.id) FILTER(WHERE c."startDate">=today AND c."startDate"<today+31) upcoming
 INTO grouped FROM public."Contract" c JOIN public."MoveInCase" m ON m."contractId"=c.id
 WHERE c."organizationId"=org AND m."organizationId"=org AND c.status='ACTIVE' AND m.status IN ('PENDING','IN_PROGRESS');
 IF grouped.overdue IS DISTINCT FROM ARRAY[org||1,org||8] OR grouped.passed IS DISTINCT FROM ARRAY[org||2]
   OR grouped.unbooked IS DISTINCT FROM ARRAY[org||3,org||8] OR grouped.upcoming IS DISTINCT FROM ARRAY[org||2,org||3,org||4]
 THEN RAISE EXCEPTION 'move-in queue mismatch'; END IF;
 RESET ROLE;
END
$test$;
ROLLBACK;
