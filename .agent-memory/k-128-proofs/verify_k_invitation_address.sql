-- K51/K117. Address on historical receipt versus current person. No UI, no transport.
BEGIN;
DO $test$
DECLARE
 org text:=gen_random_uuid()::text;
 person text:=org||'-person';
 a text:=org||'-a@example.invalid';
 b text:=org||'-b@example.invalid';
 confirmed uuid:=gen_random_uuid();
 pending uuid:=gen_random_uuid();
 fresh uuid:=gen_random_uuid();
 receipt jsonb;
BEGIN
 INSERT INTO public."Organization"(id,name,"legalName") VALUES(org,'QA address','QA address');
 INSERT INTO public."Person"(id,"organizationId","firstName","lastName",email) VALUES(person,org,'Synthetic','Contact',a);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 PERFORM public.prepare_person_invitation_delivery(org,person,NULL,confirmed,'https://example.invalid');
 PERFORM public.confirm_person_invitation_delivery(org,person,confirmed,replace(org||confirmed::text,'-',''));
 PERFORM public.prepare_person_invitation_delivery(org,person,NULL,pending,'https://example.invalid');
 RESET ROLE;
 UPDATE public."Person" SET email=b WHERE id=person AND "organizationId"=org;
 SET LOCAL ROLE service_role;
 receipt:=public.prepare_person_invitation_delivery(org,person,NULL,confirmed,'https://example.invalid');
 IF receipt->>'confirmed' IS DISTINCT FROM 'true' OR receipt->>'email' IS DISTINCT FROM a
   OR receipt ?| ARRAY['token','code','tokenHash'] OR (receipt->'invitation') ?| ARRAY['token','code','tokenHash']
 THEN RAISE EXCEPTION 'historical receipt not distinct from current address or unexpected code field'; END IF;
 BEGIN
   PERFORM public.prepare_person_invitation_delivery(org,person,NULL,pending,'https://example.invalid');
   RAISE EXCEPTION 'stale preparation accepted';
 EXCEPTION WHEN SQLSTATE 'PT409' THEN IF SQLERRM <> 'invitation_delivery_expired' THEN RAISE; END IF; END;
 BEGIN
   PERFORM public.confirm_person_invitation_delivery(org,person,pending,replace(org||pending::text,'-',''));
   RAISE EXCEPTION 'stale confirmation accepted';
 EXCEPTION WHEN SQLSTATE 'PT409' THEN IF SQLERRM <> 'invitation_delivery_expired' THEN RAISE; END IF; END;
 receipt:=public.prepare_person_invitation_delivery(org,person,NULL,fresh,'https://example.invalid');
 IF receipt->>'email' IS DISTINCT FROM b OR receipt->>'confirmed' IS DISTINCT FROM 'false'
 OR receipt->>'id' IS DISTINCT FROM fresh::text THEN RAISE EXCEPTION 'new address reused old receipt'; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM public."Invitation" WHERE "organizationId"=org) <> 1
 OR NOT EXISTS (SELECT FROM public."InvitationDelivery" WHERE id=pending AND "closedAt" IS NOT NULL AND "invitationId" IS NULL)
 OR EXISTS(SELECT FROM public."OutboxEvent" WHERE "organizationId"=org)
 THEN RAISE EXCEPTION 'unexpected side effect or stale delivery not closed'; END IF;
END;
$test$;
ROLLBACK;
