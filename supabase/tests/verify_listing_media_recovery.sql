-- FAD-189: durable recovery and adoption/cleanup share a lock and identity.
BEGIN;
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);
DO $test$
DECLARE
  prefix text := 'media-recovery-'||gen_random_uuid()::text;
  bound_key text := prefix||'/bound.png';
  orphan_key text := prefix||'/orphan.png';
  claimed_key text := prefix||'/claimed.png';
  claimed uuid;
BEGIN
  INSERT INTO public."Organization"(id,name,"legalName") VALUES(prefix,'Media recovery','Media recovery fixture');
  INSERT INTO public."Brand" ("organizationId",name,slug,"legalDisplayName","isPrimary")
    VALUES(prefix,'Media recovery',prefix,'Media recovery fixture',true);
  INSERT INTO public."Property"(id,"organizationId",name,address,city) VALUES(prefix||'-property',prefix,'Fixture','Testgatan 1','Teststad');
  INSERT INTO public."Unit"(id,"organizationId","propertyId","unitNumber",type,address,city)
    VALUES(prefix||'-unit',prefix,prefix||'-property','001','APARTMENT','Testgatan 1','Teststad');
  -- Run the registration using the actual restricted service role.
  EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM public.register_listing_media_recovery(prefix,prefix||'-unit','fresh','IMAGE',prefix||'/'||prefix||'-unit/image/fresh.png');
  BEGIN
    PERFORM public.register_listing_media_recovery(prefix,prefix||'-unit','fresh','IMAGE','foreign/path.png');
    RAISE EXCEPTION 'foreign_media_key_accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  EXECUTE 'RESET ROLE';
  IF NOT EXISTS(SELECT 1 FROM public."ListingMediaDeletion" WHERE "storageKey"=prefix||'/'||prefix||'-unit/image/fresh.png') THEN
    RAISE EXCEPTION 'service_recovery_registration_missing';
  END IF;
  IF has_table_privilege('service_role','public."ListingMediaDeletion"','SELECT') OR has_function_privilege('authenticated','public.register_listing_media_recovery(text,text,text,public."MediaKind",text)','EXECUTE') THEN RAISE EXCEPTION 'recovery_grants_exposed'; END IF;
  INSERT INTO public."ListingMediaDeletion"("storageKey","notBefore")
    VALUES(bound_key,clock_timestamp()+interval '1 hour'),
      (orphan_key,clock_timestamp()-interval '1 minute'),(claimed_key,clock_timestamp()-interval '1 minute');
  PERFORM public.append_listing_media(prefix,prefix||'-unit',prefix||'-media','IMAGE',bound_key);
  IF EXISTS(SELECT 1 FROM public."ListingMediaDeletion" WHERE "storageKey"=bound_key)
     OR NOT EXISTS(SELECT 1 FROM public."UnitMedia" WHERE id=prefix||'-media' AND "storageKey"=bound_key) THEN
    RAISE EXCEPTION 'adoption_not_atomic';
  END IF;
  PERFORM public.append_listing_media(prefix,prefix||'-unit',prefix||'-media','IMAGE',bound_key);
  IF (SELECT count(*) FROM public."UnitMedia" WHERE id=prefix||'-media')<>1 THEN RAISE EXCEPTION 'duplicate_retry'; END IF;
  BEGIN
    PERFORM public.append_listing_media(prefix,prefix||'-unit',prefix||'-media','IMAGE',orphan_key);
    RAISE EXCEPTION 'identity_conflict_accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;

  -- A late registration from a racing retry cannot make a bound file eligible.
  INSERT INTO public."ListingMediaDeletion"("storageKey","notBefore") VALUES(bound_key,clock_timestamp()-interval '1 minute');
  IF EXISTS(SELECT 1 FROM public.claim_listing_media_deletions(1,bound_key)) THEN RAISE EXCEPTION 'bound_file_claimed'; END IF;
  PERFORM public.append_listing_media(prefix,prefix||'-unit',prefix||'-media','IMAGE',bound_key);
  IF EXISTS(SELECT 1 FROM public."ListingMediaDeletion" WHERE "storageKey"=bound_key) THEN RAISE EXCEPTION 'late_registration_not_reconciled'; END IF;

  BEGIN
    PERFORM public.append_listing_media(prefix,prefix||'-unit',prefix||'-expired','IMAGE',orphan_key);
    RAISE EXCEPTION 'expired_recovery_adopted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  IF NOT EXISTS(SELECT 1 FROM public."ListingMediaDeletion" WHERE "storageKey"=orphan_key)
     OR EXISTS(SELECT 1 FROM public."UnitMedia" WHERE id=prefix||'-expired') THEN RAISE EXCEPTION 'rollback_lost_recovery'; END IF;
  SELECT "claimToken" INTO claimed FROM public.claim_listing_media_deletions(1,orphan_key);
  IF claimed IS NULL THEN RAISE EXCEPTION 'orphan_not_recoverable'; END IF;
  IF NOT public.finish_listing_media_deletion(orphan_key,claimed,true) THEN RAISE EXCEPTION 'orphan_not_completed'; END IF;

  SELECT "claimToken" INTO claimed FROM public.claim_listing_media_deletions(1,claimed_key);
  UPDATE public."ListingMediaDeletion" SET "notBefore"=clock_timestamp()+interval '1 hour' WHERE "storageKey"=claimed_key;
  BEGIN
    PERFORM public.append_listing_media(prefix,prefix||'-unit',prefix||'-claimed','IMAGE',claimed_key);
    RAISE EXCEPTION 'claimed_file_adopted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  IF EXISTS(SELECT 1 FROM public."UnitMedia" WHERE id=prefix||'-claimed') THEN RAISE EXCEPTION 'claimed_file_reference_created'; END IF;
  IF has_function_privilege('authenticated','public.append_listing_media(text,text,text,public."MediaKind",text)','EXECUTE')
     OR has_function_privilege('anon','public.append_listing_media(text,text,text,public."MediaKind",text)','EXECUTE') THEN
    RAISE EXCEPTION 'media_command_exposed';
  END IF;
END;
$test$;
ROLLBACK;
