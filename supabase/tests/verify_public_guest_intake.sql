BEGIN;
DO $test$
DECLARE
  org_id text := gen_random_uuid()::text;
  slug text := 'intake-' || gen_random_uuid()::text;
  property_id text := gen_random_uuid()::text;
  unit_id text := gen_random_uuid()::text;
  subscription_id text := gen_random_uuid()::text;
  other_org_id text := gen_random_uuid()::text;
  operation_id uuid := gen_random_uuid();
  payload jsonb := '{"name":"Test Person","email":"fixture@example.invalid","phone":"070 123 4567","city":"Vadstena","address":"Testgatan 1","apartmentNumber":"1101","masterKey":"yes","commonArea":false,"description":"Ett test av ett trasigt rör."}';
  receipt jsonb;
  retry jsonb;
  interest jsonb;
  unknown_receipt jsonb;
  request_id text;
BEGIN
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  INSERT INTO public."Organization"(id,name,"legalName") VALUES(org_id,'Intake test','Intake test AB');
  INSERT INTO public."Organization"(id,name,"legalName") VALUES(other_org_id,'Unrelated test','Unrelated test AB');
  INSERT INTO public."Brand"("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES(org_id,'Intake test',slug,'Intake test AB',true);
  INSERT INTO public."Property"(id,"organizationId",name,address,city) VALUES(property_id,org_id,'Testfastighet','Testgatan 1','Vadstena');
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber","apartmentNumber",type,address,city) VALUES(unit_id,org_id,property_id,'TEST','1101','APARTMENT','Testgatan 1','Vadstena');
  INSERT INTO public."WebhookSubscription" (id,"organizationId",url,secret,events)
    VALUES (subscription_id,org_id,'https://example.test/webhooks','synthetic',ARRAY['maintenance_request.created']),
      (gen_random_uuid()::text,other_org_id,'https://example.test/webhooks','synthetic',ARRAY['maintenance_request.created']);
  -- Exercise actual PostgREST database privileges, not just JWT claims.
  EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM set_config('faddebo.transactional_maintenance_create','off',true);
  receipt := public.submit_public_intake(slug,operation_id,'maintenance',payload,repeat('a',64));
  retry := public.submit_public_intake(slug,operation_id,'maintenance',payload,repeat('a',64));
  IF receipt IS DISTINCT FROM retry OR NOT EXISTS (
    SELECT 1 FROM public."PublicIntake" g JOIN public."MaintenanceRequest" m ON m.id=g."maintenanceRequestId"
    WHERE g.id=receipt->>'id' AND g."organizationId"=org_id AND m."propertyId"=property_id AND m."unitId"=unit_id
      AND m."personId" IS NULL AND NOT m."masterKeyAllowed" AND g."requestedMasterKey" AND NOT g."masterKeyVerified" AND NOT g."needsLinking"
  ) THEN RAISE EXCEPTION 'guest_maintenance_not_correct'; END IF;
  SELECT "maintenanceRequestId" INTO STRICT request_id FROM public."PublicIntake" WHERE id=receipt->>'id';
  IF current_setting('faddebo.transactional_maintenance_create',true) IS DISTINCT FROM 'off'
    OR (SELECT count(*) FROM public."WebhookDelivery" WHERE "subscriptionId"=subscription_id) <> 1
    OR NOT EXISTS (
      SELECT 1 FROM public."WebhookDelivery" delivery WHERE "subscriptionId"=subscription_id
        AND "organizationId"=org_id AND "eventType"='maintenance_request.created' AND "eventId"='evt_maintenance_created_'||request_id
        AND delivery.payload->'data'=jsonb_build_object('maintenanceRequestId',request_id,'requestNumber',receipt->'requestNumber','title','Felanmälan från webbplatsen')
    ) THEN RAISE EXCEPTION 'guest_created_webhook_not_atomic_or_idempotent'; END IF;
  BEGIN
    PERFORM public.submit_public_intake(slug,operation_id,'maintenance',payload,repeat('b',64));
    RAISE EXCEPTION 'guest_conflict_not_detected';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
  END;
  unknown_receipt := public.submit_public_intake(slug,gen_random_uuid(),'maintenance',payload||'{"address":"Okänd adress"}'::jsonb,repeat('c',64));
  IF NOT EXISTS (SELECT 1 FROM public."PublicIntake" g JOIN public."MaintenanceRequest" m ON m.id=g."maintenanceRequestId" WHERE g.id=unknown_receipt->>'id' AND g."needsLinking" AND m."propertyId" IS NULL) THEN RAISE EXCEPTION 'unknown_address_lost'; END IF;
  interest := public.submit_public_intake(slug,gen_random_uuid(),'interest','{"name":"Test Person","email":"fixture@example.invalid","phone":"070 123 4567","city":"Vadstena","rooms":"2","maxRent":"9000","moveIn":"Flexibel","householdSize":"2"}'::jsonb,repeat('d',64));
  IF NOT EXISTS (SELECT 1 FROM public."PublicIntake" WHERE id=interest->>'id' AND kind='interest' AND "maxRent"=9000 AND "organizationId"=org_id) THEN RAISE EXCEPTION 'interest_not_saved'; END IF;
  IF (SELECT count(*) FROM public."OutboxEvent" WHERE "organizationId"=org_id AND "eventType" IN ('maintenance.mail.internal','maintenance.mail.receipt','interest.mail.internal','interest.mail.receipt')) <> 6 THEN RAISE EXCEPTION 'guest_mail_not_atomic'; END IF;
  IF (SELECT count(*) FROM public."WebhookDelivery" WHERE "subscriptionId"=subscription_id) <> 2
    OR EXISTS (SELECT 1 FROM public."WebhookDelivery" WHERE "organizationId"=other_org_id)
    THEN RAISE EXCEPTION 'guest_created_webhook_incorrect_scope_or_kind'; END IF;
  EXECUTE 'RESET ROLE';
  IF has_table_privilege('anon','public."PublicIntake"','SELECT') OR has_function_privilege('anon','public.submit_public_intake(text,uuid,text,jsonb,text)','EXECUTE') OR has_function_privilege('authenticated','public.submit_public_intake(text,uuid,text,jsonb,text)','EXECUTE') THEN RAISE EXCEPTION 'guest_privilege_leak'; END IF;
END
$test$;
ROLLBACK;
