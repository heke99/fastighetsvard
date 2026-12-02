BEGIN;
DO $test$
DECLARE
  active_id uuid := '00000000-0000-4000-8000-000000000001';
  untracked_id uuid := '00000000-0000-4000-8000-000000000002';
  fenced_id uuid := '00000000-0000-4000-8000-000000000003';
  protected_until timestamptz;
  retirement timestamptz;
BEGIN
  INSERT INTO storage.objects(bucket_id,name) VALUES ('listing-media-staging','!fixture-invalid-name'),
    ('listing-media-staging',active_id::text),('listing-media-staging',untracked_id::text),
    ('listing-media-staging',fenced_id::text);
  INSERT INTO public."ListingStageCleanup"(id,"protectedUntil","cleanedAt","claimToken") VALUES
    (active_id,clock_timestamp()+interval '3 hours',NULL,NULL),
    (fenced_id,clock_timestamp()-interval '1 hour',clock_timestamp(),gen_random_uuid());
  SELECT "protectedUntil" INTO protected_until FROM public."ListingStageCleanup" WHERE id=active_id;
  IF has_function_privilege('authenticated','public.confirm_legacy_listing_stage_retirement()','EXECUTE')
    OR has_function_privilege('authenticated','public.pause_legacy_listing_stage_adoption()','EXECUTE')
    OR has_function_privilege('anon','public.adopt_legacy_listing_stage_batch(integer)','EXECUTE') THEN
    RAISE EXCEPTION 'legacy_adoption_exposed';
  END IF;

  EXECUTE 'SET LOCAL ROLE service_role';
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  IF public.adopt_legacy_listing_stage_batch(100) <> 0 THEN RAISE EXCEPTION 'unconfirmed_adoption'; END IF;
  retirement := public.confirm_legacy_listing_stage_retirement();
  IF retirement IS DISTINCT FROM public.confirm_legacy_listing_stage_retirement()
    OR public.adopt_legacy_listing_stage_batch(100) <> 0 THEN RAISE EXCEPTION 'invalid_retirement_grace'; END IF;

  EXECUTE 'RESET ROLE';
  UPDATE public."ListingStageAdoption" SET "legacyUploadsRetiredAt"=statement_timestamp()-interval '3 hours 1 minute';
  EXECUTE 'SET LOCAL ROLE service_role';
  IF public.adopt_legacy_listing_stage_batch(1) <> 0
    OR public.adopt_legacy_listing_stage_batch(1) <> 0 THEN RAISE EXCEPTION 'active_or_invalid_object_adopted'; END IF;
  IF public.adopt_legacy_listing_stage_batch(1) <> 1
    OR public.adopt_legacy_listing_stage_batch(1) <> 1 THEN RAISE EXCEPTION 'legacy_object_not_adopted'; END IF;
  IF public.protect_listing_stage(fenced_id) THEN RAISE EXCEPTION 'adoption_removed_renewal_fence'; END IF;
  IF NOT public.pause_legacy_listing_stage_adoption() OR public.adopt_legacy_listing_stage_batch(100) <> 0 THEN
    RAISE EXCEPTION 'adoption_not_paused';
  END IF;
  IF public.confirm_legacy_listing_stage_retirement() <= retirement OR public.adopt_legacy_listing_stage_batch(100) <> 0 THEN
    RAISE EXCEPTION 'adoption_grace_not_reset';
  END IF;
  EXECUTE 'RESET ROLE';

  IF NOT EXISTS (SELECT 1 FROM public."ListingStageCleanup" WHERE id=active_id AND "protectedUntil"=protected_until AND "claimToken" IS NULL)
    OR NOT EXISTS (SELECT 1 FROM public."ListingStageCleanup" WHERE id=untracked_id AND "protectedUntil"<=statement_timestamp())
    OR NOT EXISTS (SELECT 1 FROM public."ListingStageCleanup" WHERE id=fenced_id AND "cleanedAt" IS NULL AND "claimToken" IS NOT NULL)
    OR (SELECT count(*) FROM storage.objects WHERE bucket_id='listing-media-staging' AND name IN (active_id::text,untracked_id::text,fenced_id::text))<>3 THEN
    RAISE EXCEPTION 'unexpected_legacy_adoption_state';
  END IF;
END;
$test$;
ROLLBACK;
