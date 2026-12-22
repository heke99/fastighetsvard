-- K05/K30. Swedish calendar bounds and co-tenants without a separate PersonRole.
BEGIN;
DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  today date := (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date;
  residents text[];
  api_residents text[];
BEGIN
  INSERT INTO public."Organization" (id,name,"legalName") VALUES (org,'Test','Test');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES (org,'Test',org,'Test',true);
  INSERT INTO public."Property" (id,"organizationId",name,address,city) VALUES (org,org,'Test','Test','Test');
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city)
    SELECT org||'-u'||i,org,org,i::text,'APARTMENT','Test','Test' FROM generate_series(1,6) i;
  INSERT INTO public."Person" (id,"organizationId","firstName","lastName")
    SELECT org||'-p'||i,org,'Test','Synthetic' FROM generate_series(1,6) i;
  INSERT INTO public."Contract" (id,"organizationId","unitId","contractNumber","startDate","endDate",status,rent)
    SELECT org||'-c'||i,org,org||'-u'||i,i::text,CASE WHEN i=1 THEN today WHEN i=4 THEN today+1 ELSE today-20 END,
      CASE WHEN i=2 THEN today WHEN i=5 THEN today-1 END,'ACTIVE',5500 FROM generate_series(1,6) i;
  INSERT INTO public."ContractParty" ("contractId","personId",role)
    SELECT org||'-c'||i,org||'-p'||i,CASE WHEN i=3 THEN 'CO_TENANT' ELSE 'TENANT' END::public."ContractPartyRole"
      FROM generate_series(1,6) i;
  INSERT INTO public."Termination" ("organizationId","contractId","requestedByPersonId","desiredMoveOutDate","earliestEndDate","effectiveEndDate",status)
    SELECT org,org||'-c'||i,org||'-p'||i,day,day,day,'CONFIRMED' FROM (VALUES(3,today),(6,today-1)) t(i,day);
  SELECT array_agg(cp."personId" ORDER BY cp."personId") INTO residents
    FROM public."ContractParty" cp JOIN public."Contract" c ON c.id=cp."contractId"
    WHERE c."organizationId"=org AND cp.role IN ('TENANT','CO_TENANT') AND public.current_tenancy(c);
  SELECT array_agg(id ORDER BY id) INTO api_residents FROM public.api_tenant_catalog
    WHERE "organizationId"=org AND "hasActiveContract";
  IF residents IS DISTINCT FROM ARRAY[org||'-p1',org||'-p2',org||'-p3'] OR api_residents IS DISTINCT FROM residents
    THEN RAISE EXCEPTION 'K30 six candidates must give three current residents'; END IF;
END
$test$;
ROLLBACK;
