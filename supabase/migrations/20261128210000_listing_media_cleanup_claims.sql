BEGIN;

-- Also cover environments that already applied the unreleased editor change.
-- Legacy workers fail closed; they cannot observe newly staged upload keys.
REVOKE SELECT, UPDATE, DELETE ON public."ListingMediaDeletion" FROM service_role;

-- A plain MVCC queue read may still see a stage while its adopting transaction
-- holds the row lock. Claiming under that same row lock fences every Storage
-- delete from adoption; expiring leases permit retries after a worker crash.
ALTER TABLE public."ListingMediaDeletion"
  ADD COLUMN "claimToken" uuid,
  ADD COLUMN "claimedAt" timestamptz,
  ADD COLUMN "leaseUntil" timestamptz,
  ADD CONSTRAINT listing_media_deletion_claim_consistency CHECK (
    ("claimToken" IS NULL AND "claimedAt" IS NULL AND "leaseUntil" IS NULL)
    OR ("claimToken" IS NOT NULL AND "claimedAt" IS NOT NULL AND "leaseUntil" IS NOT NULL)
  );

CREATE FUNCTION public.claim_listing_media_deletions(p_limit integer DEFAULT 30, p_storage_key text DEFAULT NULL)
RETURNS TABLE("storageKey" text, "claimToken" uuid, attempts integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
BEGIN
  PERFORM public.assert_service_role();
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 30 THEN
    RAISE EXCEPTION 'invalid_cleanup_batch_size' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
    WITH eligible AS (
      SELECT pending."storageKey"
      FROM public."ListingMediaDeletion" AS pending
      WHERE pending."notBefore" <= clock_timestamp()
        AND (pending."leaseUntil" IS NULL OR pending."leaseUntil" <= clock_timestamp())
        AND (p_storage_key IS NULL OR pending."storageKey" = p_storage_key)
      ORDER BY pending.attempts, pending."createdAt", pending."storageKey"
      FOR UPDATE SKIP LOCKED
      LIMIT p_limit
    )
    UPDATE public."ListingMediaDeletion" AS pending
      SET "claimToken" = gen_random_uuid(), "claimedAt" = clock_timestamp(),
          "leaseUntil" = clock_timestamp() + interval '5 minutes'
      FROM eligible
      WHERE pending."storageKey" = eligible."storageKey"
      RETURNING pending."storageKey", pending."claimToken", pending.attempts;
END;
$function$;
REVOKE ALL ON FUNCTION public.claim_listing_media_deletions(integer,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_listing_media_deletions(integer,text) TO service_role;

CREATE FUNCTION public.finish_listing_media_deletion(p_storage_key text, p_claim_token uuid, p_absent boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
BEGIN
  PERFORM public.assert_service_role();
  IF p_claim_token IS NULL OR p_absent IS NULL THEN
    RAISE EXCEPTION 'invalid_cleanup_completion' USING ERRCODE = '22023';
  END IF;
  IF p_absent THEN
    DELETE FROM public."ListingMediaDeletion"
      WHERE "storageKey" = p_storage_key AND "claimToken" = p_claim_token;
  ELSE
    -- Never move notBefore into the future: once cleanup was eligible, this
    -- key must remain ineligible for adoption even if its Storage result was
    -- uncertain. Only the holder of the current token may release the lease.
    UPDATE public."ListingMediaDeletion"
      SET attempts = attempts + 1, "claimToken" = NULL, "claimedAt" = NULL, "leaseUntil" = NULL
      WHERE "storageKey" = p_storage_key AND "claimToken" = p_claim_token;
  END IF;
  RETURN FOUND;
END;
$function$;
REVOKE ALL ON FUNCTION public.finish_listing_media_deletion(text,uuid,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_listing_media_deletion(text,uuid,boolean) TO service_role;

-- Preserve the canonical optimistic edit and atomic photo adoption. No worker
-- can claim a row this transaction holds; a claim already committed prohibits
-- adoption even if a future uploader were to extend the stage timestamp.
CREATE OR REPLACE FUNCTION public.edit_listing_record_versioned(
  p_organization_id text, p_user_id text, p_record_type text, p_record_id text, p_values jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
  v_updated_at timestamp without time zone;
  v_old_photo text;
  v_new_photo_key text;
  v_token text;
  v_expiry timestamptz;
  v_claim_token uuid;
BEGIN
  PERFORM public.assert_service_role();
  IF NOT (p_values ? 'expectedUpdatedAt') OR NOT EXISTS (
    SELECT 1 FROM public."User" WHERE id = p_user_id AND "organizationId" = p_organization_id AND "isActive"
  ) THEN RAISE EXCEPTION 'invalid_edit_context' USING ERRCODE = '42501'; END IF;
  IF p_record_type = 'property' THEN
    SELECT "photoUrl" INTO v_old_photo FROM public."Property"
      WHERE id = p_record_id AND "organizationId" = p_organization_id FOR UPDATE;
    v_token := split_part(COALESCE(p_values->>'photoUrl', ''), '/', 6);
    IF p_values->>'photoUrl' IS DISTINCT FROM v_old_photo
      AND p_values->>'photoUrl' = '/api/media/fastighet/' || p_record_id || '/' || v_token
      AND v_token ~ '^[a-f0-9-]{36}$' THEN
      v_new_photo_key := 'property-photos/' || p_record_id || '/' || v_token;
      SELECT "notBefore", "claimToken" INTO v_expiry, v_claim_token
        FROM public."ListingMediaDeletion" WHERE "storageKey" = v_new_photo_key FOR UPDATE;
      IF NOT FOUND OR v_expiry <= clock_timestamp() OR v_claim_token IS NOT NULL THEN
        RAISE EXCEPTION 'property_photo_stage_expired' USING ERRCODE = '40001';
      END IF;
    END IF;
  END IF;
  IF NOT public.edit_listing_record(p_organization_id, p_user_id, p_record_type, p_record_id, p_values) THEN
    RETURN NULL;
  END IF;
  CASE p_record_type
    WHEN 'property' THEN SELECT "updatedAt" INTO v_updated_at FROM public."Property" WHERE id = p_record_id AND "organizationId" = p_organization_id;
    WHEN 'unit' THEN SELECT "updatedAt" INTO v_updated_at FROM public."Unit" WHERE id = p_record_id AND "organizationId" = p_organization_id;
    WHEN 'listing' THEN SELECT "updatedAt" INTO v_updated_at FROM public."Listing" WHERE id = p_record_id AND "organizationId" = p_organization_id;
    ELSE RAISE EXCEPTION 'invalid_record_type' USING ERRCODE = '22023';
  END CASE;
  IF v_new_photo_key IS NOT NULL THEN DELETE FROM public."ListingMediaDeletion" WHERE "storageKey" = v_new_photo_key; END IF;
  RETURN jsonb_build_object('updatedAt', v_updated_at);
END;
$function$;
REVOKE ALL ON FUNCTION public.edit_listing_record_versioned(text,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.edit_listing_record_versioned(text,text,text,text,jsonb) TO service_role;

COMMIT;
