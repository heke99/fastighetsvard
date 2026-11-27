BEGIN;
DO $test$
DECLARE
  p text := gen_random_uuid()::text;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  INSERT INTO public."Organization" (id,name,"legalName") VALUES (p,'Test','Test AB');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary")
  VALUES (p,'Test',p,'Test AB',true);
  INSERT INTO public."Property" (id,"organizationId",name,address,city)
  VALUES (p||'-p',p,'Test','Testgatan 1','Teststad');
  INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city)
  VALUES (p||'-u',p,p||'-p','1','APARTMENT','Testgatan 1','Teststad');
  INSERT INTO public."Person" (id,"organizationId","firstName","lastName") VALUES (p||'-person',p,'Test','Person');
  INSERT INTO public."Contract" (id,"organizationId","unitId","contractNumber","startDate",rent)
  VALUES (p||'-c',p,p||'-u','TEST',CURRENT_DATE,100);
  INSERT INTO public."ContractVersion" (id,"contractId","versionNumber",content)
  VALUES (p||'-v',p||'-c',1,'{}');
  INSERT INTO public."SigningSession" (id,"organizationId","contractId","contractVersionId","expiresAt")
  VALUES (p||'-s',p,p||'-c',p||'-v',LOCALTIMESTAMP+interval '10 minutes');
  INSERT INTO public."SigningChallenge" (id,"organizationId","signingSessionId","contractId","contractVersionId",
    "personId","destinationHash","codeHash","expiresAt","pendingDelivery")
  VALUES (p||'-old',p,p||'-s',p||'-c',p||'-v',p||'-person','dest','old',LOCALTIMESTAMP+interval '10 minutes',false),
         (p||'-new',p,p||'-s',p||'-c',p||'-v',p||'-person','dest','new',LOCALTIMESTAMP+interval '10 minutes',true);
  BEGIN
    PERFORM public.verify_signing_challenge(p||'-new',p||'-person','new');
    RAISE EXCEPTION 'pending_challenge_should_not_verify';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'signing_challenge_cancelled' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT 1 FROM public."SigningChallenge" WHERE id=p||'-old' AND "cancelledAt" IS NOT NULL) THEN
    RAISE EXCEPTION 'existing_challenge_cancelled_before_delivery';
  END IF;
  IF NOT public.confirm_signing_challenge_delivery(p||'-new') THEN
    RAISE EXCEPTION 'delivery_not_confirmed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."SigningChallenge" WHERE id=p||'-old' AND "cancelledAt" IS NOT NULL)
     OR NOT EXISTS (SELECT 1 FROM public."SigningChallenge" WHERE id=p||'-new' AND NOT "pendingDelivery") THEN
    RAISE EXCEPTION 'delivery_did_not_switch_active_challenge';
  END IF;
END
$test$;
ROLLBACK;
