BEGIN;
DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  protected_id text := org_id||'-protected';
  regular_id text := org_id||'-regular';
  addr text := org_id||'@example.invalid';
BEGIN
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  INSERT INTO public."Organization"(id,name,"legalName") VALUES(org_id,'Fixture','Fixture AB');
  INSERT INTO public."Brand"("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES(org_id,'Fixture',org_id,'Fixture AB',true);
  INSERT INTO public."Property"(id,"organizationId",name,address,city) VALUES(org_id||'-property',org_id,'Fixture','Testgatan 1','Teststad');
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,address,city) VALUES(org_id||'-unit',org_id,org_id||'-property','1','APARTMENT','Testgatan 1','Teststad');
  INSERT INTO public."Person"(id,"organizationId","firstName","lastName",email,"protectedIdentity") VALUES(protected_id,org_id,'Fixture','Protected',addr,true),(regular_id,org_id,'Fixture','Regular',null,false);
  INSERT INTO public."PersonRole"("personId",role) VALUES(protected_id,'TENANT'),(regular_id,'TENANT');
  INSERT INTO public."Contract"(id,"organizationId","unitId","contractNumber",status,"startDate",rent) VALUES(org_id||'-contract',org_id,org_id||'-unit','FIXTURE','ACTIVE',CURRENT_DATE-30,5000);
  INSERT INTO public."ContractParty"("contractId","personId",role) VALUES(org_id||'-contract',protected_id,'TENANT');
  IF EXISTS(SELECT 1 FROM public.api_customer_catalog WHERE id=protected_id)
    OR EXISTS(SELECT 1 FROM public.api_tenant_catalog WHERE id=protected_id) THEN RAISE EXCEPTION 'protected_identity_exposed_in_api'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.api_customer_catalog WHERE id=regular_id)
    OR NOT EXISTS(SELECT 1 FROM public.api_tenant_catalog WHERE id=regular_id) THEN RAISE EXCEPTION 'regular_identity_missing'; END IF;
  UPDATE public."Contract" SET "endDate"=(CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date+3 WHERE id=org_id||'-contract';
  INSERT INTO public."Contract"(id,"organizationId","unitId","contractNumber",status,"startDate",rent)
    VALUES(org_id||'-future-contract',org_id,org_id||'-unit','FUTURE','ACTIVE',
      (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date+4,5000);
  INSERT INTO public."ContractParty"("contractId","personId",role)
    VALUES(org_id||'-future-contract',regular_id,'TENANT');
  EXECUTE 'SET LOCAL ROLE service_role';
  IF NOT EXISTS(SELECT 1 FROM public.admin_unit_report_export WHERE id=org_id||'-unit'
    AND "contractNumber"='FIXTURE' AND "firstName"='Skyddad' AND "lastName"='person') THEN
    RAISE EXCEPTION 'current_contract_selection_or_protected_mask_incorrect';
  END IF;
  EXECUTE 'RESET ROLE';

  INSERT INTO public."Termination"(id,"organizationId","contractId","requestedByPersonId","desiredMoveOutDate","earliestEndDate","effectiveEndDate",status)
    SELECT org_id||'-ended', org_id, org_id||'-contract', protected_id, day-1, day-1, day-1, 'CONFIRMED'
    FROM (SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date AS day) fixture;
  EXECUTE 'SET LOCAL ROLE service_role';
  IF NOT EXISTS (SELECT 1 FROM public.admin_unit_report_export WHERE id=org_id||'-unit'
    AND "contractNumber" IS NULL AND "firstName" IS NULL AND "lastName" IS NULL) THEN
    RAISE EXCEPTION 'ended_or_future_report_contract_visible';
  END IF;
  EXECUTE 'RESET ROLE';
  BEGIN
    PERFORM public.upsert_external_customer(org_id,'Fixture','Protected',addr,null,false,null,null,null,null,'fixture-provider','fixture-external-id');
    RAISE EXCEPTION 'protected_identity_matched';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'customer_not_available' THEN RAISE; END IF;
  END;
  IF EXISTS(SELECT 1 FROM public."ExternalReference" WHERE "organizationId"=org_id) THEN RAISE EXCEPTION 'protected_identity_reference_created'; END IF;
END
$test$;
ROLLBACK;
