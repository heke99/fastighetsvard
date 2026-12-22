BEGIN;

DO $fixture$
DECLARE
  prefix text := gen_random_uuid()::text;
  staff_auth uuid := gen_random_uuid();
  reader_auth uuid := gen_random_uuid();
  tenant_auth uuid := gen_random_uuid();
  foreign_auth uuid := gen_random_uuid();
  today date := (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date;
  review jsonb; variant text;
BEGIN
  INSERT INTO public."Organization"(id,name,"legalName") VALUES
    (prefix,'Communication fixture','Communication Fixture AB'), (prefix||'-foreign','Foreign fixture','Foreign Fixture AB');
  INSERT INTO public."Brand"("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES
    (prefix,'Fixture',prefix,'Communication Fixture AB',true),
    (prefix||'-foreign','Foreign fixture',prefix||'-foreign','Foreign Fixture AB',true);
  INSERT INTO public."Person"(id,"organizationId","firstName","lastName","optionalNotificationsEnabled","protectedIdentity") VALUES
    (prefix||'-staff',prefix,'Staff','Fixture',true,false),
    (prefix||'-a',prefix,'Current','Tenant',true,false),
    (prefix||'-b',prefix,'Optional','Declined',false,false),
    (prefix||'-c',prefix,'Secret','Identity',true,true),
    (prefix||'-future',prefix,'Future','Tenant',true,false),
    (prefix||'-former',prefix,'Former','Tenant',true,false),
    (prefix||'-guarantor',prefix,'Guarantor','Fixture',true,false),
    (prefix||'-terminated',prefix,'Moved','Out',true,false),
    (prefix||'-foreign-person',prefix||'-foreign','Foreign','Tenant',true,false);
  UPDATE public."Person" SET email=prefix||'-tenant@example.invalid' WHERE id=prefix||'-a';
  INSERT INTO auth.users(id,email) VALUES
    (staff_auth,prefix||'-staff@example.invalid'),(reader_auth,prefix||'-reader@example.invalid'),
    (tenant_auth,prefix||'-tenant@example.invalid'),(foreign_auth,prefix||'-foreign@example.invalid');
  INSERT INTO public."User"(id,"authUserId","organizationId","personId",email,"isActive","emailVerifiedAt") VALUES
    (prefix||'-staff-user',staff_auth,prefix,prefix||'-staff',prefix||'-staff@example.invalid',true,CURRENT_TIMESTAMP),
    (prefix||'-reader-user',reader_auth,prefix,NULL,prefix||'-reader@example.invalid',true,CURRENT_TIMESTAMP),
    (prefix||'-tenant-user',tenant_auth,prefix,prefix||'-a',prefix||'-tenant@example.invalid',true,CURRENT_TIMESTAMP),
    (prefix||'-foreign-user',foreign_auth,prefix||'-foreign',NULL,prefix||'-foreign@example.invalid',true,CURRENT_TIMESTAMP);
  INSERT INTO public."Role"(id,"organizationId",name,slug,"isSystem") VALUES
    (prefix||'-sender-role',prefix,'Sender fixture',prefix||'-sender',false),
    (prefix||'-reader-role',prefix,'Reader fixture',prefix||'-reader',false),
    (prefix||'-foreign-role',prefix||'-foreign','Foreign fixture',prefix||'-foreign',false);
  INSERT INTO public."RolePermission"("roleId",permission) VALUES
    (prefix||'-sender-role','messages:read'),(prefix||'-sender-role','messages:create'),(prefix||'-sender-role','persons:read'),
    (prefix||'-reader-role','messages:read'),
    (prefix||'-foreign-role','messages:read'),(prefix||'-foreign-role','messages:create');
  INSERT INTO public."UserRole"("userId","roleId") VALUES
    (prefix||'-staff-user',prefix||'-sender-role'),(prefix||'-reader-user',prefix||'-reader-role'),(prefix||'-foreign-user',prefix||'-foreign-role');
  INSERT INTO public."Property"(id,"organizationId",name,address,city) VALUES
    (prefix||'-property',prefix,'Current building','Testgatan 1','Teststad'),
    (prefix||'-empty',prefix,'Empty building','Testgatan 9','Teststad'),
    (prefix||'-foreign-property',prefix||'-foreign','Foreign building','Testgatan 2','Teststad');
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,address,city)
    SELECT prefix||'-unit-'||number,prefix,prefix||'-property',number::text,'APARTMENT','Testgatan 1','Teststad' FROM generate_series(1,5) number;
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,address,city)
    VALUES(prefix||'-foreign-unit',prefix||'-foreign',prefix||'-foreign-property','1','APARTMENT','Testgatan 2','Teststad');
  INSERT INTO public."Contract"(id,"organizationId","unitId","contractNumber",status,"startDate","endDate",rent) VALUES
    (prefix||'-contract-1',prefix,prefix||'-unit-1','1','ACTIVE',today-100,NULL,1000),
    (prefix||'-contract-2',prefix,prefix||'-unit-2','2','ACTIVE',today-100,NULL,1000),
    (prefix||'-contract-3',prefix,prefix||'-unit-3','3','ACTIVE',today+1,NULL,1000),
    (prefix||'-contract-4',prefix,prefix||'-unit-4','4','ACTIVE',today-100,today-1,1000),
    (prefix||'-contract-5',prefix,prefix||'-unit-5','5','ACTIVE',today-100,NULL,1000),
    (prefix||'-foreign-contract',prefix||'-foreign',prefix||'-foreign-unit','1','ACTIVE',today-100,NULL,1000);
  INSERT INTO public."ContractParty"("contractId","personId",role) VALUES
    (prefix||'-contract-1',prefix||'-a','TENANT'),(prefix||'-contract-1',prefix||'-b','CO_TENANT'),
    (prefix||'-contract-1',prefix||'-c','CO_TENANT'),(prefix||'-contract-1',prefix||'-guarantor','GUARANTOR'),
    (prefix||'-contract-2',prefix||'-a','TENANT'),
    (prefix||'-contract-3',prefix||'-future','TENANT'),(prefix||'-contract-4',prefix||'-former','TENANT'),
    (prefix||'-contract-5',prefix||'-terminated','TENANT'),(prefix||'-foreign-contract',prefix||'-foreign-person','TENANT');
  INSERT INTO public."Termination"("organizationId","contractId","requestedByPersonId","desiredMoveOutDate","earliestEndDate","effectiveEndDate",status)
    VALUES(prefix,prefix||'-contract-5',prefix||'-terminated',today-1,today-1,today-1,'CONFIRMED');
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff_auth)::text,true);
  FOREACH variant IN ARRAY ARRAY['matches','inactive','pending','mismatch'] LOOP
    UPDATE public."User" SET "isActive"=variant<>'inactive',
      "emailVerifiedAt"=CASE WHEN variant='pending' THEN NULL ELSE CURRENT_TIMESTAMP END WHERE id=prefix||'-tenant-user';
    UPDATE public."Person" SET email=prefix||CASE WHEN variant='mismatch' THEN '-new@example.invalid' ELSE '-tenant@example.invalid' END WHERE id=prefix||'-a';
    SET LOCAL ROLE authenticated;
    review:=public.preview_current_staff_message(prefix||'-property',false,1,NULL,'QA','QA');
    RESET ROLE;
    IF review->>'recipientCount' IS DISTINCT FROM '2'
       OR review->>'reachableCount' IS DISTINCT FROM (CASE WHEN variant IN ('matches','mismatch') THEN '1' ELSE '0' END)
       OR review->>'emailCount' IS DISTINCT FROM (CASE WHEN variant='matches' THEN '1' ELSE '0' END)
       THEN RAISE EXCEPTION 'K31/K50 incorrect channel reach for %',variant; END IF;
  END LOOP;
  IF EXISTS(SELECT FROM public."Message" WHERE "organizationId"=prefix)
    OR EXISTS(SELECT FROM public."OutboxEvent" WHERE "organizationId"=prefix) THEN RAISE EXCEPTION 'unexpected side effect'; END IF;
END;
$fixture$;
ROLLBACK;
