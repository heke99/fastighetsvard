-- K90/K91. Mirror listAdminIntegrations ordering, then exercise the actual review RPC.
BEGIN;
DO $test$
DECLARE
 org text:=gen_random_uuid()::text;
 actor text:=gen_random_uuid()::text;
 review text:=gen_random_uuid()::text;
 conflict text:=gen_random_uuid()::text;
 target text:=org||'-051';
 selected text;
 payload jsonb:='{"address":"QA only"}';
 version_at timestamp;
BEGIN
 INSERT INTO public."Organization"(id,name,"legalName") VALUES(org,'QA customer','QA customer');
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor::uuid,actor||'@example.invalid','{"claim_mode":"invitation"}');
 INSERT INTO public."User"(id,"authUserId","organizationId",email,"emailVerifiedAt") VALUES(actor,actor::uuid,org,actor||'@example.invalid',now());
 INSERT INTO public."Role"(id,"organizationId",name,slug) VALUES(org,org,'QA customer','qa-customers');
 INSERT INTO public."RolePermission"("roleId",permission) VALUES(org,'integrations:update');
 INSERT INTO public."UserRole"("userId","roleId") VALUES(actor,org);
 INSERT INTO public."Person"(id,"organizationId","firstName","lastName","protectedIdentity")
   SELECT org||'-'||lpad(n::text,3,'0'),org,'Syntetisk','Kund',n=0 FROM generate_series(0,51)n;
 INSERT INTO public."SyncReviewItem"(id,"organizationId","entityType","externalSystem","externalId",payload,reason)
 VALUES(review,org,'customer','qa','QA-customer-51',payload,'Review customer');
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 IF (SELECT count(*) FROM public."Person" p WHERE p."organizationId"=org AND NOT p."protectedIdentity" AND p.email IS NULL AND public.customer_search(p) ILIKE '%Syntetisk Kund%')<>51
 OR EXISTS(SELECT FROM public."Person" p WHERE p."organizationId"=org AND p."protectedIdentity" AND public.customer_search(p) IS NOT NULL)
 THEN RAISE EXCEPTION 'K91 name search or protected projection'; END IF;
 SELECT id INTO selected FROM public."Person" p WHERE p."organizationId"=org AND NOT p."protectedIdentity"
   AND public.customer_search(p) ILIKE '%Syntetisk Kund%' ORDER BY "lastName","firstName",id OFFSET 50 LIMIT 50;
 IF selected IS DISTINCT FROM target THEN RAISE EXCEPTION 'K91 wrong customer on second page'; END IF;
 RESET ROLE;
 SELECT "updatedAt" INTO version_at FROM public."SyncReviewItem" WHERE id=review;
 SET LOCAL ROLE service_role;
 PERFORM public.apply_sync_review_decision(org,review,actor,false,selected,NULL,payload,NULL,version_at);
 RESET ROLE;
 IF (SELECT count(*) FROM public."Person" WHERE "organizationId"=org AND address='QA only')<>1
 OR NOT EXISTS(SELECT FROM public."Person" p WHERE p.id=target AND p.address='QA only' AND public.customer_search(p) ILIKE '%QA-customer-51%')
 THEN RAISE EXCEPTION 'K91 selection did not bind target'; END IF;
 INSERT INTO public."SyncReviewItem"(id,"organizationId","entityType","externalSystem","externalId",payload,reason)
 VALUES(conflict,org,'customer','qa','QA-customer-51',payload,'Retest bound reference')
 RETURNING "updatedAt" INTO version_at;
 SET LOCAL ROLE service_role;
 BEGIN
   PERFORM public.apply_sync_review_decision(org,conflict,actor,false,org||'-001',NULL,payload,NULL,version_at);
   RAISE EXCEPTION 'K90 rebound to another namesake';
 EXCEPTION WHEN SQLSTATE 'PT409' THEN IF SQLERRM<>'sync_review_customer_bound' THEN RAISE; END IF; END;
 RESET ROLE;
 IF NOT EXISTS(SELECT FROM public."ExternalReference" WHERE "organizationId"=org AND "externalSystem"='qa' AND "externalId"='QA-customer-51' AND "personId"=target)
 OR EXISTS(SELECT FROM public."Person" WHERE id=org||'-001' AND address IS NOT NULL)
 OR EXISTS(SELECT FROM public."OutboxEvent" WHERE "organizationId"=org) THEN RAISE EXCEPTION 'K90 conflict changed data'; END IF;
END;
$test$;
ROLLBACK;
