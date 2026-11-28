BEGIN;
DO $fixture$
DECLARE
  prefix text := gen_random_uuid()::text;
  actor_auth uuid := gen_random_uuid();
  inactive_auth uuid := gen_random_uuid();
BEGIN
  INSERT INTO public."Organization"(id,name,"legalName") VALUES(prefix,'Listing recovery fixture','Listing Recovery AB');
  INSERT INTO public."Brand"("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES(prefix,'Listing fixture',prefix,'Listing Recovery AB',true);
  INSERT INTO auth.users(id,email) VALUES(actor_auth,prefix||'@example.invalid'),(inactive_auth,prefix||'-inactive@example.invalid');
  INSERT INTO public."User"(id,"authUserId","organizationId",email,"isActive") VALUES(prefix||'-actor',actor_auth,prefix,prefix||'@example.invalid',true);
  INSERT INTO public."User"(id,"authUserId","organizationId",email,"isActive") VALUES(prefix||'-inactive',inactive_auth,prefix,prefix||'-inactive@example.invalid',false);
  INSERT INTO public."Property"(id,"organizationId",name,address,city) VALUES(prefix||'-property',prefix,'Huset','Gatan 1','Teststad');
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,address,city,rent,"availableFrom")
    VALUES(prefix||'-unit',prefix,prefix||'-property','001','APARTMENT','Gatan 1','Teststad',9000,'2027-01-01');
  PERFORM set_config('ux.listing_fixture',prefix,true);
END;
$fixture$;

SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);
DO $test$
DECLARE
  prefix text := current_setting('ux.listing_fixture');
  operation_id text := gen_random_uuid()::text;
  collision_operation text := gen_random_uuid()::text;
  payload jsonb := '{"title":"Testannons","description":"En fullständig testbeskrivning.","category":"RENTAL"}';
  first_result jsonb;
  replay_result jsonb;
  next_result jsonb;
BEGIN
  first_result := public.create_admin_listing_once(prefix,prefix||'-actor',operation_id,prefix||'-unit',prefix||'-first',payload);
  IF first_result->>'id' IS NULL OR (first_result->>'rent')::numeric<>9000 THEN RAISE EXCEPTION 'creation_or_defaults_failed'; END IF;
  UPDATE public."Unit" SET rent=9500,"availableFrom"='2027-02-01' WHERE id=prefix||'-unit';
  replay_result := public.create_admin_listing_once(prefix,prefix||'-actor',operation_id,prefix||'-unit',prefix||'-different-candidate',payload);
  IF replay_result IS DISTINCT FROM first_result THEN RAISE EXCEPTION 'lost_response_replay_changed_receipt'; END IF;
  IF (SELECT count(*) FROM public."Listing" WHERE "unitId"=prefix||'-unit')<>1 THEN RAISE EXCEPTION 'replay_created_duplicate_listing'; END IF;
  IF (SELECT count(*) FROM public."AuditEvent" WHERE "entityId"=first_result->>'id' AND action='create')<>1 THEN RAISE EXCEPTION 'replay_created_duplicate_audit'; END IF;
  BEGIN
    PERFORM public.create_admin_listing_once(prefix,prefix||'-actor',operation_id,prefix||'-unit',prefix||'-changed',payload||'{"title":"Changed intention"}');
    RAISE EXCEPTION 'changed_intention_accepted';
  EXCEPTION WHEN unique_violation THEN
    IF SQLERRM NOT LIKE '%idempotency_key_reused_with_different_request%' THEN RAISE; END IF;
  END;
  IF (SELECT count(*) FROM public."Listing" WHERE "unitId"=prefix||'-unit')<>1 THEN RAISE EXCEPTION 'conflict_mutated_listing'; END IF;

  -- A candidate slug collision rolls back its incomplete claim. The next
  -- candidate uses the same operation and still creates exactly one record.
  BEGIN
    PERFORM public.create_admin_listing_once(prefix,prefix||'-actor',collision_operation,prefix||'-unit',prefix||'-first',payload);
    RAISE EXCEPTION 'duplicate_slug_accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  next_result := public.create_admin_listing_once(prefix,prefix||'-actor',collision_operation,prefix||'-unit',prefix||'-second',payload);
  IF next_result->>'id'=first_result->>'id' OR (next_result->>'rent')::numeric<>9500 THEN RAISE EXCEPTION 'second_intention_not_created'; END IF;
  IF (SELECT count(*) FROM public."Listing" WHERE "unitId"=prefix||'-unit')<>2 THEN RAISE EXCEPTION 'slug_retry_created_extra_listing'; END IF;
  BEGIN
    PERFORM public.create_admin_listing_once(prefix||'-other',prefix||'-actor',operation_id,prefix||'-unit',prefix||'-foreign',payload);
    RAISE EXCEPTION 'cross_org_actor_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.create_admin_listing_once(prefix,prefix||'-inactive',operation_id,prefix||'-unit',prefix||'-inactive',payload);
    RAISE EXCEPTION 'inactive_actor_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF has_function_privilege('anon','public.create_admin_listing_once(text,text,text,text,text,jsonb)','execute')
    OR has_function_privilege('authenticated','public.create_admin_listing_once(text,text,text,text,text,jsonb)','execute') THEN
    RAISE EXCEPTION 'listing_creation_rpc_grant_leak';
  END IF;
END;
$test$;
RESET ROLE;
ROLLBACK;
