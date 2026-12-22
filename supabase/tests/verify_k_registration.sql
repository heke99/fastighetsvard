-- No external calls. The entire graph, including counters and notices, rolls back.
BEGIN;
DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  today date := (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date;
  prefix text := 'HK-' || extract(year from today)::int || '-';
  source jsonb := jsonb_build_object('firstName','Test','lastName','Test','unitNumber','1',
    'rent',5400,'contractStartDate',today);
  receipt jsonb;
  cid text;
  pid text;
  candidate jsonb;
  test_row jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  INSERT INTO public."Organization" (id,name,"legalName") VALUES (org,'Test','Test');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES (org,'Test',org,'Test',true);
  INSERT INTO public."Property" (id,"organizationId",name,address,city)
    SELECT org||'-p'||i,org,'Test','Test','Test' FROM generate_series(1,2) i;
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city,deposit,"noticePeriodMonths")
    SELECT org||'-u'||i,org,org||'-p1',i::text,'APARTMENT','Test','Test',4000,1 FROM generate_series(1,5) i;
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city)
    VALUES (org||'-other',org,org||'-p2','other','APARTMENT','Test','Test');
  IF public.tenant_import_row_preview(org,source||jsonb_build_object('propertyId',org||'-p2'))->>'status' IS DISTINCT FROM 'error' THEN RAISE EXCEPTION 'wrong property'; END IF;
  receipt := public.apply_tenant_import_row(org,NULL,source || jsonb_build_object(
    'propertyId',org||'-p1','contractNumber',prefix||'1','contractStartDate',today-30));
  cid := receipt->>'contractId';
  pid := receipt->>'personId';
  IF NOT EXISTS (SELECT FROM public."Contract" WHERE id=cid AND "unitId"=org||'-u1' AND "noticePeriodMonths"=1 AND deposit=4000)
    THEN RAISE EXCEPTION 'wrong unit or terms %',receipt; END IF;
  INSERT INTO public."Termination" ("organizationId","contractId","requestedByPersonId","desiredMoveOutDate","earliestEndDate","effectiveEndDate",status)
    VALUES (org,cid,pid,today-1,today-1,today-1,'CONFIRMED');
  IF NOT EXISTS (SELECT FROM public.api_tenant_catalog WHERE id=pid AND NOT "hasActiveContract") THEN RAISE EXCEPTION 'ended tenancy still active'; END IF;
  source := source || jsonb_build_object('propertyId',org||'-p1');
  IF public.tenant_import_row_preview(org,source||jsonb_build_object('contractStartDate',today-1))->>'status' IS DISTINCT FROM 'skipped' THEN RAISE EXCEPTION 'last day is inclusive'; END IF;
  receipt := public.apply_tenant_import_row(org,NULL,source);
  IF NOT EXISTS (SELECT FROM public."Contract" WHERE id=receipt->>'contractId' AND "contractNumber"=prefix||'000002')
    THEN RAISE EXCEPTION 'next day or manual number collision %',receipt; END IF;
  receipt := public.apply_tenant_import_row(org,NULL,source || jsonb_build_object('unitNumber','2','contractStartDate',today+90));
  IF NOT EXISTS (SELECT FROM public."Contract" c JOIN public."ContractParty" p ON p."contractId"=c.id
      WHERE c.id=receipt->>'contractId' AND c."activatedAt" IS NULL AND p."signedAt" IS NULL AND p."signatureMethod" IS NULL
      AND NOT public.current_tenancy(c)) THEN RAISE EXCEPTION 'future signature or tenancy %',receipt; END IF;
  UPDATE public."Person" SET "protectedIdentity"=true WHERE id=pid;
  candidate := public.upsert_external_customer(org,'Test','Test',org||'@example.invalid',
    p_external_system=>'test',p_external_customer_id=>'A1');
  test_row := source||jsonb_build_object('unitNumber','4','email',org||'@example.invalid','externalSystem','test','externalCustomerId','B2');
  IF public.tenant_import_row_preview(org,test_row)->>'status' IS DISTINCT FROM 'error'
    OR public.apply_tenant_import_row(org,NULL,test_row)->>'status' IS DISTINCT FROM 'error' THEN RAISE EXCEPTION 'K53 shared address rebound'; END IF;
  test_row := test_row||jsonb_build_object('externalCustomerId','A1');
  IF public.tenant_import_row_preview(org,test_row)->>'status' IS DISTINCT FROM 'created' THEN RAISE EXCEPTION 'K53 known ID should match'; END IF;
  UPDATE public."Person" SET "protectedIdentity"=true WHERE id=candidate->>'personId';
  IF public.tenant_import_row_preview(org,test_row)->>'status' IS DISTINCT FROM 'error'
    OR public.apply_tenant_import_row(org,NULL,test_row)->>'status' IS DISTINCT FROM 'error' THEN RAISE EXCEPTION 'K120 protected identity'; END IF;
  UPDATE public."Person" SET "protectedIdentity"=false,"gdprAnonymizedAt"=now() WHERE id=candidate->>'personId';
  IF public.tenant_import_row_preview(org,test_row)->>'status' IS DISTINCT FROM 'error'
    OR public.apply_tenant_import_row(org,NULL,test_row)->>'status' IS DISTINCT FROM 'error'
    OR EXISTS (SELECT FROM public."Contract" WHERE "unitId"=org||'-u4')
    OR EXISTS (SELECT FROM public."ExternalReference" WHERE "organizationId"=org AND "externalId"='B2')
    THEN RAISE EXCEPTION 'K120 anonymized identity or partial writes'; END IF;
  IF EXISTS (SELECT FROM public.api_customer_catalog WHERE id=pid)
    OR NOT EXISTS (SELECT FROM public.admin_protected_person_catalog WHERE id=pid)
    OR has_table_privilege('authenticated','public.admin_protected_person_catalog','SELECT') THEN RAISE EXCEPTION 'protected list boundary'; END IF;
  test_row := source || jsonb_build_object('unitNumber','5','contractEndDate',today+2,'noticePeriodMonths',0,'deposit',0);
  IF public.tenant_import_row_preview(org,test_row||jsonb_build_object('contractEndDate',today-1))->>'status' IS DISTINCT FROM 'error'
    OR public.tenant_import_row_preview(org,test_row||jsonb_build_object('deposit',-1))->>'status' IS DISTINCT FROM 'error'
    OR public.tenant_import_row_preview(org,test_row||jsonb_build_object('noticePeriodMonths',37))->>'status' IS DISTINCT FROM 'error'
    THEN RAISE EXCEPTION 'K41 invalid terms'; END IF;
  receipt := public.apply_tenant_import_row(org,NULL,test_row);
  IF NOT EXISTS (SELECT FROM public."Contract" WHERE id=receipt->>'contractId' AND "noticePeriodMonths"=0
    AND deposit=0 AND "endDate"::date=today+2) THEN RAISE EXCEPTION 'K41 zero or fixed terms %',receipt; END IF;
  INSERT INTO public."Listing" (id,"organizationId","unitId",title,slug,description,category,status,rent)
    VALUES (org,org,org||'-u3','Test',org,'Test','RENTAL','PUBLISHED',5500);
  receipt := public.apply_tenant_import_row(org,NULL,source || jsonb_build_object('unitNumber','3'));
  IF receipt->>'status' IS DISTINCT FROM 'error' OR EXISTS (SELECT FROM public."Contract" WHERE "unitId"=org||'-u3')
    THEN RAISE EXCEPTION 'live listing should require review'; END IF;
  IF receipt->>'message' NOT LIKE '%1 annonser%' THEN RAISE EXCEPTION 'K40 missing conflict context'; END IF;
END
$test$;
ROLLBACK;
