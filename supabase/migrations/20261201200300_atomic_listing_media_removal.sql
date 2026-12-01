BEGIN;

CREATE FUNCTION public.delete_listing_media_once(p_media_id text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_org_id text := public.current_app_organization_id();
  v_user_id text := public.current_app_user_id();
  v_property_id text;
  v_unit_id text;
  v_storage_key text;
  v_receipt jsonb;
BEGIN
  IF v_org_id IS NULL OR v_user_id IS NULL OR NULLIF(p_media_id, '') IS NULL THEN
    RETURN false;
  END IF;

  -- One removal per immutable media identity. Serialize receipt lookup and
  -- deletion even if another transaction has already removed the media row.
  PERFORM pg_advisory_xact_lock(hashtextextended('listing.media.remove:' || p_media_id, 0));
  SELECT "responseBody" INTO v_receipt
  FROM public."OperationIdempotency"
  WHERE "organizationId" = v_org_id AND "actorType" = 'user' AND "actorId" = v_user_id
    AND operation = 'listing.media.remove' AND "idempotencyKey" = p_media_id AND status = 'COMPLETED';
  IF FOUND THEN
    RETURN COALESCE(public.app_has_property_permission('listings:update', v_receipt->>'propertyId'), false);
  END IF;

  SELECT u."propertyId", u.id, m."storageKey"
  INTO v_property_id, v_unit_id, v_storage_key
  FROM public."UnitMedia" m
  JOIN public."Unit" u ON u.id = m."unitId" AND u."organizationId" = v_org_id
  WHERE m.id = p_media_id
    AND public.app_has_property_permission('listings:update', u."propertyId")
  FOR UPDATE OF m, u;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- The existing AFTER DELETE trigger writes the Storage cleanup intent.
  DELETE FROM public."UnitMedia" WHERE id = p_media_id;
  PERFORM public.write_audit_event(
    v_org_id, 'delete', 'unit_media', p_media_id,
    jsonb_build_object('unitId', v_unit_id, 'storageCleanupQueued', v_storage_key IS NOT NULL)
  );
  INSERT INTO public."OperationIdempotency" (
    "organizationId", "actorType", "actorId", operation, "idempotencyKey", "requestHash",
    status, "responseStatus", "responseBody", "completedAt"
  ) VALUES (
    v_org_id, 'user', v_user_id, 'listing.media.remove', p_media_id, p_media_id,
    'COMPLETED', 200, jsonb_build_object('propertyId', v_property_id), CURRENT_TIMESTAMP
  );
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.delete_listing_media_once(text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.delete_listing_media_once(text) TO authenticated;

CREATE INDEX "OperationIdempotency_removed_listing_media"
ON public."OperationIdempotency" ("organizationId", "idempotencyKey")
WHERE operation = 'listing.media.remove' AND status = 'COMPLETED';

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
  IF EXISTS (
    SELECT 1 FROM public."OperationIdempotency"
    WHERE "organizationId" = p_organization_id AND operation = 'listing.media.remove'
      AND "idempotencyKey" = p_media_id AND status = 'COMPLETED'
  ) THEN
    RAISE EXCEPTION 'media_removed' USING ERRCODE = 'PT409';
  END IF;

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
CREATE OR REPLACE FUNCTION public.register_listing_media_recovery(
 p_organization_id text,p_unit_id text,p_media_id text,p_kind public."MediaKind",p_storage_key text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp
AS $function$
DECLARE pending public."ListingMediaDeletion"%ROWTYPE;
  expected_prefix text;
BEGIN
 PERFORM public.assert_service_role();
 PERFORM 1 FROM public."Unit" WHERE id=p_unit_id AND "organizationId"=p_organization_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'unit_not_found' USING ERRCODE='P0002'; END IF;
  IF EXISTS (
    SELECT 1 FROM public."OperationIdempotency"
    WHERE "organizationId" = p_organization_id AND operation = 'listing.media.remove'
      AND "idempotencyKey" = p_media_id AND status = 'COMPLETED'
  ) THEN
    RAISE EXCEPTION 'media_removed' USING ERRCODE = 'PT409';
  END IF;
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
