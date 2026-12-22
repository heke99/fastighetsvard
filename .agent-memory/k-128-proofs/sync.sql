-- K122. Only the RPC half of the same single-email case as sync-local.test.ts.
BEGIN;
SET LOCAL lock_timeout='1s';
DO $test$
DECLARE
 org text:=gen_random_uuid()::text;
 person text:=gen_random_uuid()::text;
 email_value text:=org||'@example.invalid';
 payload jsonb:=jsonb_build_object('externalId','unrelated','name','Synthetic','email',email_value);
 reason_value text:='Enbart e-post räcker inte för att koppla kunden. Granska identiteten.';
 receipt jsonb;
 repeated jsonb;
BEGIN
 INSERT INTO public."Organization"(id,name,"legalName") VALUES(org,'QA sync','QA sync');
 INSERT INTO public."Person"(id,"organizationId","firstName","lastName",email)
 VALUES(person,org,'Test','Contact',email_value);
 PERFORM set_config('request.jwt.claim.role','service_role',true);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 IF (SELECT count(*) FROM public."Person" WHERE "organizationId"=org AND email=email_value AND NOT "protectedIdentity")<>1
 OR EXISTS(SELECT FROM public."ExternalReference" WHERE "organizationId"=org) THEN RAISE EXCEPTION 'fixture mismatch'; END IF;
 receipt:=public.queue_sync_review(org,NULL,'customer','mock','unrelated',payload,reason_value);
 repeated:=public.queue_sync_review(org,NULL,'customer','mock','unrelated',payload,reason_value);
 RESET ROLE;
 IF receipt IS DISTINCT FROM repeated OR receipt->>'id' IS NULL OR receipt->>'organizationId' IS DISTINCT FROM org
 OR receipt->>'entityType' IS DISTINCT FROM 'customer' OR receipt->>'externalSystem' IS DISTINCT FROM 'mock'
 OR receipt->>'externalId' IS DISTINCT FROM 'unrelated' OR receipt->>'status' IS DISTINCT FROM 'PENDING'
 OR receipt->'payload' IS DISTINCT FROM payload OR receipt->>'reason' IS DISTINCT FROM reason_value
 OR (SELECT count(*) FROM public."SyncReviewItem" WHERE "organizationId"=org)<>1
 OR EXISTS(SELECT FROM public."ExternalReference" WHERE "organizationId"=org)
 OR EXISTS(SELECT FROM public."OutboxEvent" WHERE "organizationId"=org)
 OR (SELECT count(*) FROM public."Person" WHERE "organizationId"=org)<>1
 THEN RAISE EXCEPTION 'review, replay or unintended link'; END IF;
END;
$test$;
ROLLBACK;
