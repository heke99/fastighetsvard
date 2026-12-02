BEGIN;

CREATE TABLE public."ListingStageCleanup" (
  id uuid PRIMARY KEY,
  "protectedUntil" timestamptz NOT NULL,
  "claimToken" uuid,
  "claimedAt" timestamptz,
  "cleanedAt" timestamptz
);

ALTER TABLE public."ListingStageCleanup" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."ListingStageCleanup" FROM PUBLIC, anon, authenticated, service_role;
CREATE INDEX "ListingStageCleanup_pending" ON public."ListingStageCleanup" ("protectedUntil", id)
WHERE "cleanedAt" IS NULL;

CREATE FUNCTION public.protect_listing_stage(p_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  -- Storage upload links last two hours. Keep a margin for in-flight work.
  INSERT INTO public."ListingStageCleanup" (id, "protectedUntil")
  VALUES (p_id, clock_timestamp() + interval '3 hours')
  ON CONFLICT (id) DO UPDATE
    SET "protectedUntil" = GREATEST("ListingStageCleanup"."protectedUntil", EXCLUDED."protectedUntil")
    WHERE "ListingStageCleanup"."claimToken" IS NULL AND "ListingStageCleanup"."cleanedAt" IS NULL;
  RETURN FOUND;
END;
$function$;

CREATE FUNCTION public.claim_listing_stage_cleanup(p_limit integer)
RETURNS TABLE (id uuid, "claimToken" uuid)
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
  WITH due AS (
    SELECT s.id
    FROM public."ListingStageCleanup" s
    WHERE s."cleanedAt" IS NULL
      AND s."protectedUntil" <= statement_timestamp()
      AND (s."claimedAt" IS NULL OR s."claimedAt" < statement_timestamp() - interval '5 minutes')
    ORDER BY s."protectedUntil", s.id
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 1), 1), 100)
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public."ListingStageCleanup" s
  SET "claimToken" = gen_random_uuid(), "claimedAt" = statement_timestamp()
  FROM due WHERE s.id = due.id
  RETURNING s.id, s."claimToken";
$function$;

CREATE FUNCTION public.finish_listing_stage_cleanup(p_id uuid, p_token uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  -- Preserve the claimed identity so a delayed cleanup cannot delete a
  -- renewed file at this key after another worker has acknowledged it.
  UPDATE public."ListingStageCleanup"
  SET "cleanedAt" = clock_timestamp()
  WHERE id = p_id AND "claimToken" = p_token AND "cleanedAt" IS NULL;
  RETURN FOUND;
END;
$function$;

REVOKE ALL ON FUNCTION public.protect_listing_stage(uuid), public.claim_listing_stage_cleanup(integer), public.finish_listing_stage_cleanup(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.protect_listing_stage(uuid), public.claim_listing_stage_cleanup(integer), public.finish_listing_stage_cleanup(uuid,uuid) TO service_role;

COMMIT;
