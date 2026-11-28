-- Lease fencing and adoption exclusion. No lasting writes; parallel lock cases
-- are additionally exercised by verify-listing-media-claim-concurrency.mjs.
BEGIN;

-- Test-only privileged inspection keeps production service table ACLs intact.
CREATE FUNCTION pg_temp.inspect_media_cleanup(p_key text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp
AS $inspect$ SELECT to_jsonb(pending) FROM public."ListingMediaDeletion" pending WHERE pending."storageKey"=p_key $inspect$;
REVOKE ALL ON FUNCTION pg_temp.inspect_media_cleanup(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.inspect_media_cleanup(text) TO service_role;
DO $inspection_schema$
BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO service_role', (SELECT nspname FROM pg_namespace WHERE oid=pg_my_temp_schema()));
END;
$inspection_schema$;

-- Simulate lease expiry and an invalid timestamp extension only on this test's
-- synthetic stage. Worker and adoption RPCs still execute as service_role.
CREATE FUNCTION pg_temp.set_media_cleanup_fixture(p_key text,p_expire_lease boolean,p_not_before timestamptz DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $fixture_state$
BEGIN
  IF position(current_setting('ux.cleanup_fixture') IN p_key)=0 THEN RAISE EXCEPTION 'not_fixture_key'; END IF;
  UPDATE public."ListingMediaDeletion" SET
    "leaseUntil"=CASE WHEN p_expire_lease THEN clock_timestamp()-interval '1 second' ELSE "leaseUntil" END,
    "notBefore"=COALESCE(p_not_before,"notBefore")
    WHERE "storageKey"=p_key;
END;
$fixture_state$;
REVOKE ALL ON FUNCTION pg_temp.set_media_cleanup_fixture(text,boolean,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.set_media_cleanup_fixture(text,boolean,timestamptz) TO service_role;

DO $fixture$
DECLARE
  prefix text := 'cleanup-' || gen_random_uuid()::text;
  actor_auth uuid := gen_random_uuid();
BEGIN
  INSERT INTO public."Organization" (id,name,"legalName") VALUES(prefix,'Cleanup fixture','Cleanup Fixture AB');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary") VALUES(prefix,'Cleanup fixture',prefix,'Cleanup Fixture AB',true);
  INSERT INTO auth.users(id,email) VALUES(actor_auth,prefix||'@example.invalid');
  INSERT INTO public."User"(id,"authUserId","organizationId",email,"isActive") VALUES(prefix||'-actor',actor_auth,prefix,prefix||'@example.invalid',true);
  INSERT INTO public."Property"(id,"organizationId",name,address,city,"updatedAt") VALUES(prefix||'-property',prefix,'Before','Testgatan 1','Teststad','2020-01-01');
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,address,city)
    VALUES(prefix||'-unit',prefix,prefix||'-property','001','APARTMENT','Testgatan 1','Teststad');
  INSERT INTO public."UnitMedia"(id,"unitId",kind,url,"storageKey","sortOrder")
    VALUES(prefix||'-media',prefix||'-unit','IMAGE','/api/media/annons/'||prefix||'-media',prefix||'/unit/media.png',0);
  PERFORM set_config('ux.cleanup_fixture',prefix,true);
END;
$fixture$;
SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);
DO $test$
DECLARE
  prefix text := current_setting('ux.cleanup_fixture');
  future_key text := 'property-photos/'||prefix||'-property/11111111-1111-1111-1111-111111111111';
  due_key text := 'property-photos/'||prefix||'-property/22222222-2222-2222-2222-222222222222';
  old_token uuid;
  new_token uuid;
  current_token uuid;
  before_expiry timestamptz;
  result_count integer;
  finished boolean;
  inspected jsonb;
BEGIN
  INSERT INTO public."ListingMediaDeletion"("storageKey","notBefore") VALUES
    (future_key,clock_timestamp()+interval '1 hour'),(due_key,clock_timestamp()-interval '1 minute');
  SELECT count(*) INTO result_count FROM public.claim_listing_media_deletions(1,future_key);
  IF result_count <> 0 THEN RAISE EXCEPTION 'future_stage_claimed'; END IF;
  SELECT "claimToken" INTO old_token FROM public.claim_listing_media_deletions(1,due_key);
  IF old_token IS NULL THEN RAISE EXCEPTION 'due_stage_not_claimed'; END IF;
  SELECT count(*) INTO result_count FROM public.claim_listing_media_deletions(1,due_key);
  IF result_count <> 0 THEN RAISE EXCEPTION 'active_lease_claimed_twice'; END IF;
  IF public.finish_listing_media_deletion(due_key,gen_random_uuid(),true) THEN RAISE EXCEPTION 'wrong_token_completed'; END IF;

  PERFORM pg_temp.set_media_cleanup_fixture(due_key,true);
  SELECT "claimToken" INTO new_token FROM public.claim_listing_media_deletions(1,due_key);
  IF new_token IS NULL OR new_token=old_token THEN RAISE EXCEPTION 'expired_lease_not_fenced'; END IF;
  IF public.finish_listing_media_deletion(due_key,old_token,true) OR public.finish_listing_media_deletion(due_key,old_token,false) THEN
    RAISE EXCEPTION 'stale_worker_modified_new_lease';
  END IF;
  before_expiry := (pg_temp.inspect_media_cleanup(due_key)->>'notBefore')::timestamptz;
  IF NOT public.finish_listing_media_deletion(due_key,new_token,false) THEN RAISE EXCEPTION 'current_failure_not_recorded'; END IF;
  inspected := pg_temp.inspect_media_cleanup(due_key);
  IF inspected IS NULL OR (inspected->>'attempts')::integer<>1 OR inspected->>'claimToken' IS NOT NULL OR inspected->>'leaseUntil' IS NOT NULL OR (inspected->>'notBefore')::timestamptz IS DISTINCT FROM before_expiry THEN
    RAISE EXCEPTION 'failed_cleanup_lost_or_stage_reopened';
  END IF;
  SELECT "claimToken" INTO current_token FROM public.claim_listing_media_deletions(1,due_key);
  finished := public.finish_listing_media_deletion(due_key,current_token,true);
  inspected := pg_temp.inspect_media_cleanup(due_key);
  IF NOT finished OR inspected IS NOT NULL THEN
    RAISE EXCEPTION 'verified_absence_not_completed';
  END IF;

  -- Prove the adoption command explicitly rejects a claim, independently of
  -- its normal expiry guard. Production cleanup never extends notBefore.
  PERFORM pg_temp.set_media_cleanup_fixture(future_key,false,clock_timestamp()-interval '1 second');
  SELECT "claimToken" INTO current_token FROM public.claim_listing_media_deletions(1,future_key);
  PERFORM pg_temp.set_media_cleanup_fixture(future_key,false,clock_timestamp()+interval '1 hour');
  BEGIN
    PERFORM public.edit_listing_record_versioned(prefix,prefix||'-actor','property',prefix||'-property',
      jsonb_build_object('name','Must not adopt','address','Testgatan 1','city','Teststad','publiclyListed',false,'expectedUpdatedAt','2020-01-01T00:00:00',
        'photoUrl','/api/media/fastighet/'||prefix||'-property/11111111-1111-1111-1111-111111111111'));
    RAISE EXCEPTION 'claimed_stage_adopted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
  END;
  IF (SELECT "photoUrl" FROM public."Property" WHERE id=prefix||'-property') IS NOT NULL THEN RAISE EXCEPTION 'failed_adoption_changed_photo'; END IF;
  IF (pg_temp.inspect_media_cleanup(future_key)->>'claimToken')::uuid IS DISTINCT FROM current_token THEN
    RAISE EXCEPTION 'failed_adoption_lost_claim';
  END IF;

  DELETE FROM public."UnitMedia" WHERE id=prefix||'-media';
  SELECT count(*) INTO result_count FROM public.claim_listing_media_deletions(1,prefix||'/unit/media.png');
  IF result_count <> 1 THEN RAISE EXCEPTION 'explicit_deleted_media_not_immediately_claimable'; END IF;
  IF has_function_privilege('anon','public.claim_listing_media_deletions(integer,text)','execute')
    OR has_function_privilege('authenticated','public.claim_listing_media_deletions(integer,text)','execute')
    OR has_function_privilege('authenticated','public.finish_listing_media_deletion(text,uuid,boolean)','execute') THEN RAISE EXCEPTION 'cleanup_rpc_grant_leak'; END IF;
END;
$test$;
RESET ROLE;
ROLLBACK;
