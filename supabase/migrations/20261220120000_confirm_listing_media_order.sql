BEGIN;

-- Reject clients without a reviewed order. Keep the existing per-media receipt.
DROP FUNCTION public.delete_listing_media_once(text);
CREATE FUNCTION public.delete_listing_media_once(p_media_id text, p_expected_ids text[])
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

  SELECT m."unitId" INTO v_unit_id FROM public."UnitMedia" m WHERE m.id = p_media_id;
  IF NOT FOUND THEN RETURN false; END IF;

  -- Other media writers serialize on Unit before touching UnitMedia. Recheck
  -- the media after acquiring that lock because it may have been removed.
  SELECT u."propertyId" INTO v_property_id FROM public."Unit" u
  WHERE u.id = v_unit_id AND u."organizationId" = v_org_id
  FOR UPDATE;
  IF NOT FOUND OR NOT public.app_has_property_permission('listings:update', v_property_id) THEN
    RETURN false;
  END IF;

  -- The same Unit lock and total order as reorder_listing_media. Check after
  -- receipt replay, so a lost response doesn't turn a saved deletion into a conflict.
  IF p_expected_ids IS DISTINCT FROM (
    SELECT array_agg(id ORDER BY "sortOrder", "createdAt", id)
    FROM public."UnitMedia" WHERE "unitId" = v_unit_id
  ) THEN
    RETURN false;
  END IF;

  SELECT m."storageKey" INTO v_storage_key FROM public."UnitMedia" m
  WHERE m.id = p_media_id AND m."unitId" = v_unit_id
  FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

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

REVOKE ALL ON FUNCTION public.delete_listing_media_once(text, text[]) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.delete_listing_media_once(text, text[]) TO authenticated;

COMMIT;
