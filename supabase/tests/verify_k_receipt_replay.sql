-- K48/K49. No external service. Isolated invitation receipts are rolled back.
BEGIN;
DO $test$
DECLARE
 org text:=gen_random_uuid()::text;
 person text:=org||'-person';
 op_a uuid:=gen_random_uuid();
 op_b uuid:=gen_random_uuid();
 hash_a text:=replace(op_a::text,'-','')||replace(org,'-','');
 hash_b text:=replace(op_b::text,'-','')||replace(org,'-','');
 first_result jsonb;
 retry_result jsonb;
 old_receipt jsonb;
 new_receipt jsonb;
BEGIN
 INSERT INTO public."Organization"(id,name,"legalName") VALUES(org,'QA receipt','QA receipt');
 INSERT INTO public."Person"(id,"organizationId","firstName","lastName",email) VALUES(person,org,'Synthetic','Contact',org||'@example.invalid');
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 first_result:=public.prepare_person_invitation_delivery(org,person,NULL,op_a,'https://example.invalid');
 IF first_result->>'id' IS DISTINCT FROM op_a::text OR first_result->>'confirmed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'A not new'; END IF;
 PERFORM public.confirm_person_invitation_delivery(org,person,op_a,hash_a);
 first_result:=public.prepare_person_invitation_delivery(org,person,NULL,op_b,'https://example.invalid');
 retry_result:=public.prepare_person_invitation_delivery(org,person,NULL,op_b,'https://example.invalid');
 IF first_result IS DISTINCT FROM retry_result OR retry_result->>'id' IS DISTINCT FROM op_b::text OR retry_result->>'confirmed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'K48 pending B not reused'; END IF;
 old_receipt:=public.prepare_person_invitation_delivery(org,person,NULL,op_a,'https://example.invalid');
 IF old_receipt->>'confirmed' IS DISTINCT FROM 'true' OR old_receipt#>>'{invitation,revokedAt}' IS NOT NULL THEN RAISE EXCEPTION 'A changed before confirmation of B'; END IF;
 PERFORM public.confirm_person_invitation_delivery(org,person,op_b,hash_b);
 PERFORM public.confirm_person_invitation_delivery(org,person,op_b,hash_b);
 old_receipt:=public.prepare_person_invitation_delivery(org,person,NULL,op_a,'https://example.invalid');
 new_receipt:=public.prepare_person_invitation_delivery(org,person,NULL,op_b,'https://example.invalid');
 IF old_receipt->>'confirmed' IS DISTINCT FROM 'true' OR old_receipt#>>'{invitation,revokedAt}' IS NULL
 OR new_receipt->>'confirmed' IS DISTINCT FROM 'true' OR new_receipt#>>'{invitation,revokedAt}' IS NOT NULL
 OR NOT coalesce((new_receipt#>>'{invitation,expiresAt}')::timestamp>now(),false)
 THEN RAISE EXCEPTION 'K49 invalid historical/current validity'; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM public."InvitationDelivery" WHERE "organizationId"=org) <> 2
 OR (SELECT count(*) FROM public."Invitation" WHERE "organizationId"=org) <> 2
 OR (SELECT count(*) FROM public."Invitation" WHERE "organizationId"=org AND "revokedAt" IS NULL AND "tokenHash"=hash_b) <> 1
 OR EXISTS(SELECT FROM public."OutboxEvent" WHERE "organizationId"=org) THEN RAISE EXCEPTION 'K48 duplicate receipt or job'; END IF;
END;
$test$;
ROLLBACK;
