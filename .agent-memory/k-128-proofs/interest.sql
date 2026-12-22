BEGIN;
SET LOCAL lock_timeout='2s';
DO $test$
DECLARE
 org text:=gen_random_uuid()::text;
 actor text:=org||'-staff';
 staff_auth uuid:=gen_random_uuid();
 bid text;
 intake_id text:=gen_random_uuid()::text;
 initial_version timestamptz:=now()-interval '2 minutes';
 server_version timestamptz:=now()-interval '1 minute';
 draft text:='Synthetic B';
 latest record;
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
 INSERT INTO public."RolePermission" ("roleId",permission) VALUES(actor,'applications:read'),(actor,'applications:update');
 SELECT id INTO STRICT bid FROM public."Brand" WHERE "organizationId"=org;
 INSERT INTO public."PublicIntake" (id,"organizationId","brandId","operationId",kind,"requestHash",name,email,phone,city,"updatedAt")
 VALUES(intake_id,org,bid,gen_random_uuid(),'interest',repeat('a',64),'Test',actor||'@example.invalid','00000','Test',initial_version);
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.jwt.claim.sub',staff_auth::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff_auth)::text,true);
 -- K71. Same predicates and role as updateInterest. Two drafts from a common version.
 UPDATE public."PublicIntake" SET status='CONTACTED',note='Synthetic A',"updatedAt"=server_version
 WHERE id=intake_id AND "organizationId"=org AND kind='interest' AND "updatedAt"=initial_version;
 IF NOT FOUND THEN RAISE EXCEPTION 'first edit failed'; END IF;
 UPDATE public."PublicIntake" SET status='VIEWING',note=draft,"updatedAt"=now()
 WHERE id=intake_id AND "organizationId"=org AND kind='interest' AND "updatedAt"=initial_version;
 IF FOUND THEN RAISE EXCEPTION 'obsolete edit accepted'; END IF;
 SELECT status,note,"updatedAt" INTO STRICT latest FROM public."PublicIntake" WHERE id=intake_id AND "organizationId"=org AND kind='interest';
 IF latest.note IS DISTINCT FROM 'Synthetic A' OR latest.status IS DISTINCT FROM 'CONTACTED' OR latest."updatedAt" IS DISTINCT FROM server_version
   THEN RAISE EXCEPTION 'latest values wrong'; END IF;
 UPDATE public."PublicIntake" SET status='VIEWING',note=draft,"updatedAt"=now()
 WHERE id=intake_id AND "organizationId"=org AND kind='interest' AND "updatedAt"=latest."updatedAt";
 IF NOT FOUND OR NOT EXISTS(SELECT FROM public."PublicIntake" WHERE id=intake_id AND status='VIEWING' AND note=draft AND "updatedAt"=now())
   THEN RAISE EXCEPTION 'retry after refresh failed'; END IF;
 RESET ROLE;
END
$test$;
ROLLBACK;
