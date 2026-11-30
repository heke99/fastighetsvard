BEGIN;

CREATE OR REPLACE FUNCTION public.claim_listing_media_deletions(p_limit integer DEFAULT 30, p_storage_key text DEFAULT NULL)
RETURNS TABLE("storageKey" text, "claimToken" uuid, attempts integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
BEGIN
  PERFORM public.assert_service_role();
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 30 THEN
    RAISE EXCEPTION 'invalid_cleanup_batch_size' USING ERRCODE='22023';
  END IF;
  RETURN QUERY WITH eligible AS (
    SELECT pending."storageKey" FROM public."ListingMediaDeletion" pending
    WHERE pending."notBefore" <= clock_timestamp()
      AND (pending."leaseUntil" IS NULL OR pending."leaseUntil" <= clock_timestamp())
      AND (p_storage_key IS NULL OR pending."storageKey"=p_storage_key)
      AND NOT EXISTS (SELECT 1 FROM public."UnitMedia" media WHERE media."storageKey"=pending."storageKey")
    ORDER BY pending.attempts,pending."createdAt",pending."storageKey"
    FOR UPDATE OF pending SKIP LOCKED LIMIT p_limit
  ) UPDATE public."ListingMediaDeletion" pending
    SET "claimToken"=gen_random_uuid(),"claimedAt"=clock_timestamp(),"leaseUntil"=clock_timestamp()+interval '5 minutes'
    FROM eligible WHERE pending."storageKey"=eligible."storageKey"
    RETURNING pending."storageKey",pending."claimToken",pending.attempts;
END;
$function$;
REVOKE ALL ON FUNCTION public.claim_listing_media_deletions(integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_listing_media_deletions(integer,text) TO service_role;

-- Adoption shares the cleanup row lock. A cleanup worker can never reserve a
-- file between the adoption check and the committed UnitMedia reference.
CREATE OR REPLACE FUNCTION public.append_listing_media(
  p_organization_id text, p_unit_id text, p_media_id text, p_kind public."MediaKind", p_storage_key text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
  pending public."ListingMediaDeletion"%ROWTYPE;
  existing public."UnitMedia"%ROWTYPE;
BEGIN
  PERFORM public.assert_service_role();
  PERFORM 1 FROM public."Unit"
    WHERE id=p_unit_id AND "organizationId"=p_organization_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unit_not_found' USING ERRCODE='P0002'; END IF;

  SELECT * INTO pending FROM public."ListingMediaDeletion" WHERE "storageKey"=p_storage_key FOR UPDATE;
  IF FOUND AND pending."claimToken" IS NOT NULL THEN
    RAISE EXCEPTION 'media_cleanup_started' USING ERRCODE='PT409';
  END IF;
  SELECT * INTO existing FROM public."UnitMedia" WHERE id=p_media_id;
  IF FOUND THEN
    IF existing."unitId" IS DISTINCT FROM p_unit_id OR existing.kind IS DISTINCT FROM p_kind
       OR existing."storageKey" IS DISTINCT FROM p_storage_key THEN
      RAISE EXCEPTION 'media_identity_conflict' USING ERRCODE='PT409';
    END IF;
    DELETE FROM public."ListingMediaDeletion" WHERE "storageKey"=p_storage_key;
    RETURN;
  END IF;

  IF pending."storageKey" IS NOT NULL AND pending."notBefore" <= clock_timestamp() THEN
    RAISE EXCEPTION 'media_cleanup_started' USING ERRCODE='PT409';
  END IF;
  -- Missing cleanup rows are accepted for an older, already running release.
  -- New finalizations always register a durable recovery row before upload.
  INSERT INTO public."UnitMedia"(id,"unitId",kind,url,"storageKey","sortOrder")
    SELECT p_media_id,p_unit_id,p_kind,'/api/media/annons/'||p_media_id,p_storage_key,
      COALESCE(MAX("sortOrder"),-1)+1 FROM public."UnitMedia" WHERE "unitId"=p_unit_id;
  DELETE FROM public."ListingMediaDeletion" WHERE "storageKey"=p_storage_key;
END;
$function$;
REVOKE ALL ON FUNCTION public.append_listing_media(text,text,text,public."MediaKind",text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.append_listing_media(text,text,text,public."MediaKind",text) TO service_role;

-- Keep direct queue SELECT/UPDATE/DELETE revoked. Registration is a scoped
-- service command using the same unit/queue lock order as adoption.
CREATE FUNCTION public.register_listing_media_recovery(
 p_organization_id text,p_unit_id text,p_media_id text,p_kind public."MediaKind",p_storage_key text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp
AS $function$
DECLARE pending public."ListingMediaDeletion"%ROWTYPE;
  expected_prefix text;
BEGIN
 PERFORM public.assert_service_role();
 PERFORM 1 FROM public."Unit" WHERE id=p_unit_id AND "organizationId"=p_organization_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'unit_not_found' USING ERRCODE='P0002'; END IF;
 expected_prefix:=p_organization_id||'/'||p_unit_id||'/'||lower(p_kind::text)||'/'||p_media_id||'.';
 IF p_media_id IS NULL OR p_media_id !~ '^[A-Za-z0-9_-]{1,128}$' OR p_kind IS NULL
 OR p_storage_key IS NULL
 OR left(p_storage_key,length(expected_prefix))<>expected_prefix
 OR substring(p_storage_key from length(expected_prefix)+1) NOT IN ('jpg','png','webp','avif')
 THEN RAISE EXCEPTION 'invalid_media_recovery_key' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM public."UnitMedia" WHERE "storageKey"=p_storage_key) THEN RETURN; END IF;
 INSERT INTO public."ListingMediaDeletion"("storageKey","notBefore")
 VALUES(p_storage_key,clock_timestamp()+interval '24 hours') ON CONFLICT ("storageKey") DO NOTHING;
 SELECT * INTO pending FROM public."ListingMediaDeletion" WHERE "storageKey"=p_storage_key FOR UPDATE;
 IF NOT FOUND OR pending."claimToken" IS NOT NULL OR pending."notBefore"<=clock_timestamp()
 THEN RAISE EXCEPTION 'media_cleanup_started' USING ERRCODE='PT409'; END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.register_listing_media_recovery(text,text,text,public."MediaKind",text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.register_listing_media_recovery(text,text,text,public."MediaKind",text) TO service_role;

COMMIT;
