BEGIN;

DO $test$
DECLARE
  v_active uuid := gen_random_uuid();
  v_due uuid := gen_random_uuid();
  v_first uuid;
  v_retry uuid;
BEGIN
  INSERT INTO public."ListingStageCleanup" (id, "protectedUntil") VALUES
    (v_active, clock_timestamp() - interval '1 minute'),
    (v_due, clock_timestamp() - interval '1 minute');

  SET LOCAL ROLE service_role;
  IF NOT public.protect_listing_stage(v_active) THEN
    RAISE EXCEPTION 'renewal did not protect the staging key';
  END IF;
  SELECT "claimToken" INTO STRICT v_first FROM public.claim_listing_stage_cleanup(1) WHERE id = v_due;
  IF public.protect_listing_stage(v_due) THEN
    RAISE EXCEPTION 'renewal escaped cleanup fencing';
  END IF;
  IF EXISTS (SELECT 1 FROM public.claim_listing_stage_cleanup(100) WHERE id IN (v_due, v_active)) THEN
    RAISE EXCEPTION 'an active or already claimed object was selected';
  END IF;
  RESET ROLE;

  UPDATE public."ListingStageCleanup" SET "claimedAt" = clock_timestamp() - interval '6 minutes'
  WHERE id = v_due;
  SET LOCAL ROLE service_role;
  SELECT "claimToken" INTO STRICT v_retry FROM public.claim_listing_stage_cleanup(1) WHERE id = v_due;
  IF v_first = v_retry OR public.finish_listing_stage_cleanup(v_due, v_first) THEN
    RAISE EXCEPTION 'an old worker token could complete a renewed claim';
  END IF;
  IF NOT public.finish_listing_stage_cleanup(v_due, v_retry) OR public.protect_listing_stage(v_due) THEN
    RAISE EXCEPTION 'the cleaned key could be reused by an old ticket';
  END IF;
  IF has_function_privilege('authenticated', 'public.claim_listing_stage_cleanup(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'cleanup claims were exposed to an app user';
  END IF;
  RESET ROLE;
END;
$test$;

ROLLBACK;
