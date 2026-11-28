BEGIN;

-- Unadopted property uploads are queued before the bytes are sent. The grace
-- period prevents cleanup from racing a normal upload, and adoption below
-- refuses an expired stage. Existing deletions remain immediately eligible.
ALTER TABLE public."ListingMediaDeletion" ADD COLUMN "notBefore" timestamptz NOT NULL DEFAULT now();
CREATE INDEX listing_media_deletion_ready ON public."ListingMediaDeletion" ("notBefore", attempts, "createdAt");

-- Rollout fence: an older worker SELECTs this table without observing stage
-- expiry. Restrict cleanup to SECURITY DEFINER commands before staging can be
-- used. INSERT remains available for registering the upload's cleanup intent.
REVOKE SELECT, UPDATE, DELETE ON public."ListingMediaDeletion" FROM service_role;

CREATE FUNCTION public.queue_property_photo_deletion()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_token text;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD."photoUrl" IS NOT DISTINCT FROM NEW."photoUrl" THEN RETURN NULL; END IF;
  v_token := split_part(COALESCE(OLD."photoUrl", ''), '/', 6);
  IF OLD."photoUrl" = '/api/media/fastighet/' || OLD.id || '/' || v_token AND v_token ~ '^[a-f0-9-]{36}$' THEN
    INSERT INTO public."ListingMediaDeletion"("storageKey", "notBefore")
      VALUES('property-photos/' || OLD.id || '/' || v_token, now())
      ON CONFLICT("storageKey") DO UPDATE SET "notBefore" = now();
  END IF;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.queue_property_photo_deletion() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER property_photo_deletion AFTER UPDATE OF "photoUrl" OR DELETE ON public."Property"
  FOR EACH ROW EXECUTE FUNCTION public.queue_property_photo_deletion();

-- Keep the original command and its optimistic lock authoritative. Read the
-- resulting version in the same transaction while its row lock is still held.
CREATE FUNCTION public.edit_listing_record_versioned(
  p_organization_id text, p_user_id text, p_record_type text, p_record_id text, p_values jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
  v_updated_at timestamp without time zone;
  v_old_photo text;
  v_new_photo_key text;
  v_token text;
  v_expiry timestamptz;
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
      SELECT "notBefore" INTO v_expiry FROM public."ListingMediaDeletion" WHERE "storageKey" = v_new_photo_key FOR UPDATE;
      IF NOT FOUND OR v_expiry <= clock_timestamp() THEN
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

CREATE FUNCTION public.reorder_listing_media(
  p_organization_id text, p_user_id text, p_unit_id text, p_expected_ids text[], p_media_ids text[]
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_current_ids text[];
BEGIN
  PERFORM public.assert_service_role();
  IF NOT EXISTS (
    SELECT 1 FROM public."User" WHERE id = p_user_id AND "organizationId" = p_organization_id AND "isActive"
  ) THEN RAISE EXCEPTION 'invalid_media_context' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM public."Unit" WHERE id = p_unit_id AND "organizationId" = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM 1 FROM public."UnitMedia" WHERE "unitId" = p_unit_id FOR UPDATE;
  SELECT COALESCE(array_agg(id ORDER BY "sortOrder", "createdAt", id), ARRAY[]::text[])
    INTO v_current_ids FROM public."UnitMedia" WHERE "unitId" = p_unit_id;
  IF v_current_ids IS DISTINCT FROM p_expected_ids THEN
    RAISE EXCEPTION 'optimistic_lock_conflict' USING ERRCODE = '40001';
  END IF;
  IF p_media_ids IS NULL OR cardinality(p_media_ids) <> cardinality(v_current_ids)
    OR cardinality(p_media_ids) <> (SELECT count(DISTINCT id) FROM unnest(p_media_ids) AS ids(id))
    OR NOT (p_media_ids @> v_current_ids AND p_media_ids <@ v_current_ids) THEN
    RAISE EXCEPTION 'invalid_media_order' USING ERRCODE = '22023';
  END IF;
  IF v_current_ids = p_media_ids THEN RETURN true; END IF;
  UPDATE public."UnitMedia" AS media SET "sortOrder" = ordered.position - 1
    FROM unnest(p_media_ids) WITH ORDINALITY AS ordered(id, position)
    WHERE media.id = ordered.id AND media."unitId" = p_unit_id;
  INSERT INTO public."AuditEvent" ("organizationId", "userId", "actorType", "actorId", action, "entityType", "entityId", "before", "after")
    VALUES (p_organization_id, p_user_id, 'user', p_user_id, 'reorder_media', 'unit', p_unit_id,
      jsonb_build_object('mediaIds', v_current_ids), jsonb_build_object('mediaIds', p_media_ids));
  RETURN true;
END;
$function$;
REVOKE ALL ON FUNCTION public.reorder_listing_media(text,text,text,text[],text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reorder_listing_media(text,text,text,text[],text[]) TO service_role;

COMMIT;
