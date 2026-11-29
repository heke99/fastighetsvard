BEGIN;
DO $test$
DECLARE
  org text := gen_random_uuid()::text;
  auth_id uuid := gen_random_uuid();
  other_auth uuid := gen_random_uuid();
  person text := gen_random_uuid()::text;
  other text := gen_random_uuid()::text;
  property_id text := gen_random_uuid()::text;
  listing text := gen_random_uuid()::text;
  own_app text := gen_random_uuid()::text;
  other_app text := gen_random_uuid()::text;
  result jsonb;
BEGIN
  INSERT INTO public."Organization"(id,name,"legalName") VALUES(org,'Picker fixture','Picker fixture AB');
  INSERT INTO public."Brand"("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES(org,'Picker fixture',org,'Picker fixture AB',true);
  INSERT INTO public."Property"(id,"organizationId",name,address,city) VALUES(property_id,org,'Synthetic','Testvägen','Testort');
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,address,city)
    SELECT org||'-unit-'||lpad(n::text,4,'0'),org,property_id,lpad(n::text,4,'0'),'APARTMENT','Testvägen '||n,'Testort' FROM generate_series(1,1201) n;
  IF (SELECT count(*) FROM public.contract_registration_unit_choices WHERE "organizationId"=org)<>1201 THEN RAISE EXCEPTION 'unit_picker_capped'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.contract_registration_unit_choices WHERE "organizationId"=org AND "unitNumber"='1201') THEN RAISE EXCEPTION 'last_unit_missing'; END IF;
  INSERT INTO public."Contract"("organizationId","unitId","contractNumber","startDate",rent,status)
    VALUES(org,org||'-unit-0001',org||'-contract',now(),5000,'SENT_FOR_SIGNING');
  IF EXISTS(SELECT 1 FROM public.contract_registration_unit_choices WHERE id=org||'-unit-0001') THEN RAISE EXCEPTION 'binding_contract_unit_selectable'; END IF;
  INSERT INTO auth.users(id,email) VALUES(auth_id,person||'@example.invalid'),(other_auth,other||'@example.invalid');
  INSERT INTO public."Person"(id,"organizationId","firstName","lastName") VALUES(person,org,'Own','Applicant'),(other,org,'Other','Applicant');
  INSERT INTO public."User"("authUserId","organizationId","personId",email) VALUES(auth_id,org,person,person||'@example.invalid'),(other_auth,org,other,other||'@example.invalid');
  INSERT INTO public."Listing"(id,"organizationId","unitId",slug,category,title,description) VALUES(listing,org,org||'-unit-1201',listing,'RENTAL','Synthetic listing','Synthetic description');
  INSERT INTO public."Application"(id,"organizationId","listingId","submittedAt",status) VALUES(own_app,org,listing,now()-interval '1 day','SUBMITTED'),(other_app,org,listing,now(),'SUBMITTED');
  INSERT INTO public."ApplicationMember"("applicationId","personId",role) VALUES(own_app,person,'MAIN_APPLICANT'),(other_app,other,'MAIN_APPLICANT'),(other_app,person,'CO_APPLICANT');
  INSERT INTO public."ApplicationSnapshot"("organizationId","applicationId",snapshot,"snapshotHash") VALUES(org,own_app,'{"submittedPayload":{"monthlyIncome":12345,"employment":"anstalld","message":"Do not prefill","consentVersion":"old"}}','fixture-own'),(org,other_app,'{"submittedPayload":{"monthlyIncome":99999,"employment":"student"}}','fixture-other');
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claim.sub',auth_id::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',auth_id)::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  result:=public.current_person_application_prefill();
  EXECUTE 'RESET ROLE';
  IF result#>>'{answers,monthlyIncome}'<>'12345' OR result->'answers' ? 'message' OR result->'answers' ? 'consentVersion' THEN RAISE EXCEPTION 'prefill_exposes_partner_or_reuses_consent'; END IF;
  PERFORM set_config('request.jwt.claim.sub',other_auth::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',other_auth)::text,true);
  IF public.current_person_application_prefill()#>>'{answers,monthlyIncome}'<>'99999' THEN RAISE EXCEPTION 'prefill_person_scope_wrong'; END IF;
  PERFORM set_config('request.jwt.claim.sub','',true); PERFORM set_config('request.jwt.claims','{}',true);
  IF public.current_person_application_prefill() IS NOT NULL THEN RAISE EXCEPTION 'prefill_anonymous_leak'; END IF;
  IF has_table_privilege('authenticated','public.contract_registration_unit_choices','SELECT') OR has_table_privilege('anon','public.contract_registration_unit_choices','SELECT') THEN RAISE EXCEPTION 'picker_view_public'; END IF;
END;
$test$;
ROLLBACK;
