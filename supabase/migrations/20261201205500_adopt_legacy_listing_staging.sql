BEGIN;

CREATE TABLE public."ListingStageAdoption" (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  "legacyUploadsRetiredAt" timestamptz NOT NULL,
  "lastObjectName" text,
  "completedAt" timestamptz
);
ALTER TABLE public."ListingStageAdoption" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."ListingStageAdoption" FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.confirm_legacy_listing_stage_retirement()
RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_retired_at timestamptz;
BEGIN
  PERFORM public.assert_service_role();
  -- Record the drain using database time. The clock cannot be backdated by a caller.
  INSERT INTO public."ListingStageAdoption" (singleton,"legacyUploadsRetiredAt")
    VALUES (true,clock_timestamp()) ON CONFLICT (singleton) DO NOTHING;
  SELECT "legacyUploadsRetiredAt" INTO STRICT v_retired_at FROM public."ListingStageAdoption" WHERE singleton;
  RETURN v_retired_at;
END;
$$;
REVOKE ALL ON FUNCTION public.confirm_legacy_listing_stage_retirement() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_legacy_listing_stage_retirement() TO service_role;

CREATE FUNCTION public.pause_legacy_listing_stage_adoption()
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  PERFORM public.assert_service_role();
  DELETE FROM public."ListingStageAdoption" WHERE singleton;
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.pause_legacy_listing_stage_adoption() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pause_legacy_listing_stage_adoption() TO service_role;

CREATE FUNCTION public.adopt_legacy_listing_stage_batch(p_limit integer)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_state public."ListingStageAdoption"%ROWTYPE;
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit,1),1),100);
  v_last_name text;
  v_scanned integer;
  v_adopted integer;
BEGIN
  SELECT * INTO v_state FROM public."ListingStageAdoption"
    WHERE singleton AND "completedAt" IS NULL
      AND "legacyUploadsRetiredAt" <= statement_timestamp() - interval '3 hours'
    FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN 0; END IF;

  WITH next_objects AS MATERIALIZED (
    SELECT o.name FROM storage.objects o
      WHERE o.bucket_id = 'listing-media-staging'
        AND o.name > COALESCE(v_state."lastObjectName",'')
      ORDER BY o.name LIMIT v_limit
  ), candidates AS MATERIALIZED (
    SELECT name::uuid AS id FROM next_objects
    WHERE name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ), written AS (
    INSERT INTO public."ListingStageCleanup" (id,"protectedUntil")
    SELECT id,statement_timestamp() FROM candidates
    ON CONFLICT (id) DO UPDATE SET
      "cleanedAt"=NULL, "claimedAt"=NULL,
      "claimToken"=COALESCE("ListingStageCleanup"."claimToken",gen_random_uuid()),
      "protectedUntil"=LEAST("ListingStageCleanup"."protectedUntil",EXCLUDED."protectedUntil")
      -- A legacy upload could have recreated a tombstoned key before drain.
      -- Keep its fence so renewal cannot make the same key active again.
      WHERE "ListingStageCleanup"."cleanedAt" IS NOT NULL
    RETURNING id
  )
  SELECT (SELECT max(name) FROM next_objects), (SELECT count(*) FROM next_objects), count(*)
    INTO v_last_name, v_scanned, v_adopted FROM written;

  UPDATE public."ListingStageAdoption" SET
    "lastObjectName"=COALESCE(v_last_name,"lastObjectName"),
    "completedAt"=CASE WHEN v_scanned < v_limit THEN clock_timestamp() END
    WHERE singleton;
  RETURN v_adopted;
END;
$$;
REVOKE ALL ON FUNCTION public.adopt_legacy_listing_stage_batch(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.adopt_legacy_listing_stage_batch(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_listing_stage_cleanup(p_limit integer)
RETURNS TABLE (id uuid, "claimToken" uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  PERFORM public.adopt_legacy_listing_stage_batch(p_limit);
  RETURN QUERY
  WITH due AS (
    SELECT s.id FROM public."ListingStageCleanup" s
    WHERE s."cleanedAt" IS NULL
      AND s."protectedUntil" <= statement_timestamp()
      AND (s."claimedAt" IS NULL OR s."claimedAt" < statement_timestamp() - interval '5 minutes')
    ORDER BY s."protectedUntil", s.id
    LIMIT LEAST(GREATEST(COALESCE(p_limit,1),1),100)
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public."ListingStageCleanup" s
    SET "claimToken"=gen_random_uuid(), "claimedAt"=statement_timestamp()
    FROM due WHERE s.id=due.id RETURNING s.id, s."claimToken";
END;
$$;

COMMIT;
