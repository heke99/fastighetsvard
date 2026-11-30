BEGIN;
DO $fixture$
DECLARE org text := gen_random_uuid()::text; other_org text := gen_random_uuid()::text; actor uuid := gen_random_uuid(); case_id text := gen_random_uuid()::text; role_id text := gen_random_uuid()::text; version timestamp;
BEGIN
 PERFORM set_config('request.jwt.claim.role','service_role',true);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 INSERT INTO public."Organization"(id,name,"legalName") VALUES(org,'Guest link fixture','Guest link AB'),(other_org,'Other fixture','Other fixture AB');
 INSERT INTO public."Brand"("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES(org,'Guest fixture',org,'Guest fixture AB',true),(other_org,'Other fixture',other_org,'Other fixture AB',true);
 INSERT INTO public."Property"(id,"organizationId",name,address,city) VALUES(org||'-p',org,'Fixture','Testgatan 1','Vadstena'),(other_org||'-p',other_org,'Other','Testgatan 2','Vadstena');
 INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,address,city) VALUES(org||'-u',org,org||'-p','1','APARTMENT','Testgatan 1','Vadstena');
 INSERT INTO auth.users(id,email) VALUES(actor,org||'@example.invalid');
 INSERT INTO public."User"(id,"authUserId","organizationId",email,"isActive") VALUES(org||'-staff',actor,org,org||'@example.invalid',true);
 INSERT INTO public."Role"(id,"organizationId",name,slug,"isSystem") VALUES(role_id,org,'Guest fixture','guest-fixture',false);
 INSERT INTO public."RolePermission"(id,"roleId",permission) VALUES(gen_random_uuid()::text,role_id,'maintenance:update'),(gen_random_uuid()::text,role_id,'maintenance:read');
 INSERT INTO public."UserRole"(id,"userId","roleId") VALUES(gen_random_uuid()::text,org||'-staff',role_id);
 INSERT INTO public."MaintenanceRequest"(id,"organizationId","requestNumber",category,title,description) VALUES(case_id,org,1,'Övrigt','Gästärende','Test av gästärende') RETURNING "updatedAt" INTO version;
 INSERT INTO public."PublicIntake"("organizationId","brandId","operationId",kind,"requestHash","maintenanceRequestId",name,email,phone,address,city,"apartmentNumber","requestedMasterKey","needsLinking")
 SELECT org,id,gen_random_uuid(),'maintenance',repeat('a',64),case_id,'Test Person','fixture@example.invalid','0701234567','Okänd','Vadstena','1',true,true FROM public."Brand" WHERE slug=org;
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',actor)::text,true);
 BEGIN
  PERFORM public.resolve_guest_maintenance_location(case_id,other_org||'-p',org||'-u',version,false);
  RAISE EXCEPTION 'foreign_property_allowed';
 EXCEPTION WHEN invalid_parameter_value THEN NULL;
 END;
 PERFORM public.resolve_guest_maintenance_location(case_id,org||'-p',org||'-u',version,true);
 IF NOT EXISTS(SELECT 1 FROM public."MaintenanceRequest" r JOIN public."PublicIntake" g ON g."maintenanceRequestId"=r.id WHERE r.id=case_id AND r."propertyId"=org||'-p' AND r."unitId"=org||'-u' AND r."masterKeyAllowed" AND g."masterKeyVerified" AND NOT g."needsLinking") THEN RAISE EXCEPTION 'guest_location_not_saved'; END IF;
 IF has_function_privilege('anon','public.resolve_guest_maintenance_location(text,text,text,timestamp,boolean)','EXECUTE') THEN RAISE EXCEPTION 'guest_location_anon_grant'; END IF;
END
$fixture$;
ROLLBACK;
