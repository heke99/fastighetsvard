-- Exercise direct browser-role SELECT, not merely RPC calls as a superuser.
BEGIN;

DO $fixture$
DECLARE
  prefix text := gen_random_uuid()::text;
  organization_id text := prefix || '-org';
  foreign_organization_id text := prefix || '-foreign-org';
  person_kind text;
  auth_id uuid;
BEGIN
  PERFORM set_config('test.party_prefix',prefix,true);
  INSERT INTO public."Organization" (id,name,"legalName") VALUES
    (organization_id,'RLS party test','RLS party test AB'),
    (foreign_organization_id,'Other RLS party test','Other RLS party test AB');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES
    (organization_id,'RLS party test',prefix,'RLS party test AB',true),
    (foreign_organization_id,'Other RLS party test',prefix || '-foreign','Other RLS party test AB',true);
  FOREACH person_kind IN ARRAY ARRAY['owner','co','outsider','staff','scoped','foreign'] LOOP
    auth_id := gen_random_uuid();
    PERFORM set_config('test.party_auth_' || person_kind,auth_id::text,true);
    INSERT INTO auth.users(id,email) VALUES(auth_id,prefix || '-' || person_kind || '@example.invalid');
    INSERT INTO public."Person"(id,"organizationId","firstName","lastName","protectedIdentity")
    VALUES(prefix || '-' || person_kind,CASE WHEN person_kind='foreign' THEN foreign_organization_id ELSE organization_id END,
      person_kind,'Fixture',person_kind='co');
    INSERT INTO public."User"(id,"authUserId","organizationId","personId",email)
    VALUES(prefix || '-user-' || person_kind,auth_id,CASE WHEN person_kind='foreign' THEN foreign_organization_id ELSE organization_id END,
      prefix || '-' || person_kind,prefix || '-' || person_kind || '@example.invalid');
  END LOOP;
  INSERT INTO public."Property"(id,"organizationId",name,address,city) VALUES
    (prefix || '-property',organization_id,'Test property','Testgatan 1','Teststad'),
    (prefix || '-foreign-property',foreign_organization_id,'Other property','Testgatan 9','Teststad');
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,address,city) VALUES
    (prefix || '-unit',organization_id,prefix || '-property','1','APARTMENT','Testgatan 1','Teststad'),
    (prefix || '-foreign-unit',foreign_organization_id,prefix || '-foreign-property','9','APARTMENT','Testgatan 9','Teststad');
  INSERT INTO public."Listing"(id,"organizationId","unitId",title,slug,description,category) VALUES
    (prefix || '-listing',organization_id,prefix || '-unit','Test listing',prefix,'Fixture','RENTAL'),
    (prefix || '-foreign-listing',foreign_organization_id,prefix || '-foreign-unit','Other listing',prefix || '-foreign','Fixture','RENTAL');
  INSERT INTO public."Application"(id,"organizationId","listingId") VALUES
    (prefix || '-application',organization_id,prefix || '-listing'),
    (prefix || '-foreign-application',foreign_organization_id,prefix || '-foreign-listing');
  INSERT INTO public."ApplicationMember"("applicationId","personId",role) VALUES
    (prefix || '-application',prefix || '-owner','MAIN_APPLICANT'),
    (prefix || '-application',prefix || '-co','CO_APPLICANT'),
    (prefix || '-foreign-application',prefix || '-foreign','MAIN_APPLICANT');
  INSERT INTO public."Contract"(id,"organizationId","unitId","contractNumber",status,"startDate",rent) VALUES
    (prefix || '-contract',organization_id,prefix || '-unit',prefix,'ACTIVE',CURRENT_DATE,5000),
    (prefix || '-foreign-contract',foreign_organization_id,prefix || '-foreign-unit',prefix || '-foreign','ACTIVE',CURRENT_DATE,5000);
  INSERT INTO public."ContractParty"("contractId","personId",role) VALUES
    (prefix || '-contract',prefix || '-owner','TENANT'),
    (prefix || '-contract',prefix || '-co','CO_TENANT'),
    (prefix || '-foreign-contract',prefix || '-foreign','TENANT');
  INSERT INTO public."MaintenanceRequest"(id,"organizationId","propertyId","unitId","personId","requestNumber",title,description,category)
  VALUES(prefix || '-maintenance',organization_id,prefix || '-property',prefix || '-unit',prefix || '-owner',1,'Fixture request','Fixture','VVS');
  INSERT INTO public."Document"(id,"organizationId",type,title,"storageKey","applicationId","contractId","maintenanceRequestId","personId","fileName","mimeType","sizeBytes",sha256) VALUES
    (prefix || '-application-document',organization_id,'OTHER','Application attachment',prefix || '/application',prefix || '-application',NULL,NULL,NULL,'fixture.pdf','application/pdf',10,repeat('a',64)),
    (prefix || '-contract-document',organization_id,'CONTRACT','Contract attachment',prefix || '/contract',NULL,prefix || '-contract',NULL,NULL,'fixture.pdf','application/pdf',10,repeat('b',64)),
    (prefix || '-maintenance-document',organization_id,'OTHER','Maintenance attachment',prefix || '/maintenance',NULL,NULL,prefix || '-maintenance',prefix || '-owner','fixture.pdf','application/pdf',10,repeat('c',64)),
    (prefix || '-foreign-document',foreign_organization_id,'OTHER','Other attachment',prefix || '/foreign',NULL,NULL,NULL,prefix || '-foreign','fixture.pdf','application/pdf',10,repeat('d',64));
  INSERT INTO public."UserRole"("userId","roleId") SELECT prefix || '-user-staff',id FROM public."Role" WHERE slug='property-manager' AND "organizationId" IS NULL;
  INSERT INTO public."UserRole"("userId","roleId","propertyId") SELECT prefix || '-user-scoped',id,prefix || '-property' FROM public."Role" WHERE slug='property-owner' AND "organizationId" IS NULL;
END;
$fixture$;

SET LOCAL ROLE authenticated;
DO $test$
DECLARE
  prefix text := current_setting('test.party_prefix');
  identity text;
  expected_documents integer;
  expected_members integer;
  expected_entities integer;
BEGIN
  FOREACH identity IN ARRAY ARRAY['owner','co','outsider','staff','scoped','foreign'] LOOP
    PERFORM set_config('request.jwt.claim.role','authenticated',true);
    PERFORM set_config('request.jwt.claim.sub',current_setting('test.party_auth_' || identity),true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('test.party_auth_' || identity))::text,true);
    expected_entities := CASE WHEN identity IN ('owner','co','staff') THEN 1 ELSE 0 END;
    expected_members := CASE WHEN identity='staff' THEN 2 WHEN identity IN ('owner','co') THEN 1 ELSE 0 END;
    expected_documents := CASE WHEN identity IN ('owner','staff') THEN 3 WHEN identity='co' THEN 2 ELSE 0 END;
    IF (SELECT count(*) FROM public."Application" WHERE id=prefix || '-application') <> expected_entities THEN RAISE EXCEPTION 'application visibility changed for %',identity; END IF;
    IF (SELECT count(*) FROM public."ApplicationMember" WHERE "applicationId"=prefix || '-application') <> expected_members THEN RAISE EXCEPTION 'member visibility changed for %',identity; END IF;
    IF (SELECT count(*) FROM public."Contract" WHERE id=prefix || '-contract') <> expected_entities THEN RAISE EXCEPTION 'contract visibility changed for %',identity; END IF;
    IF (SELECT count(*) FROM public."ContractParty" WHERE "contractId"=prefix || '-contract') <> expected_members THEN RAISE EXCEPTION 'party visibility changed for %',identity; END IF;
    IF (SELECT count(*) FROM public."Document" WHERE "organizationId"=prefix || '-org') <> expected_documents THEN RAISE EXCEPTION 'document visibility changed for %',identity; END IF;
    IF identity <> 'foreign' AND ((SELECT count(*) FROM public."Application" WHERE id=prefix || '-foreign-application')<>0
      OR (SELECT count(*) FROM public."Contract" WHERE id=prefix || '-foreign-contract')<>0
      OR (SELECT count(*) FROM public."Document" WHERE id=prefix || '-foreign-document')<>0) THEN RAISE EXCEPTION 'cross organization rows exposed to %',identity; END IF;
    IF identity='outsider' AND (public.app_can_read_application_member(prefix || '-application',prefix || '-owner')
      OR public.app_can_read_application_member(prefix || '-application',prefix || '-outsider')
      OR public.app_can_read_contract_party(prefix || '-contract',prefix || '-owner')
      OR public.app_can_read_contract_party(prefix || '-contract',prefix || '-outsider')) THEN RAISE EXCEPTION 'helper authorized unrelated or forged membership'; END IF;
    IF identity='owner' AND ((SELECT count(*) FROM public."Person" WHERE id=prefix || '-co')<>0
      OR public.app_can_read_application_member(prefix || '-application',prefix || '-co')
      OR public.app_can_read_contract_party(prefix || '-contract',prefix || '-co')) THEN RAISE EXCEPTION 'protected co-party identity became visible'; END IF;
  END LOOP;
END;
$test$;
RESET ROLE;

DO $acl$
BEGIN
  IF has_function_privilege('anon','public.app_can_read_application_member(text,text)','EXECUTE')
    OR has_function_privilege('anon','public.app_can_read_contract_party(text,text)','EXECUTE')
    OR has_table_privilege('authenticated','public."ApplicationMember"','INSERT')
    OR has_table_privilege('authenticated','public."ContractParty"','UPDATE') THEN
    RAISE EXCEPTION 'party read repair expanded non-read privileges';
  END IF;
END;
$acl$;
ROLLBACK;
