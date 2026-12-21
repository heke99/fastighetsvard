BEGIN;

-- Immutable content identity within one object's media type. Existing rows
-- without a verified digest are not guessed or removed.
ALTER TABLE public."UnitMedia" ADD COLUMN "contentSha256" text;
CREATE UNIQUE INDEX unit_media_verified_content ON public."UnitMedia" ("unitId",kind,"contentSha256")
  WHERE "contentSha256" IS NOT NULL;

CREATE FUNCTION public.append_listing_media(
  p_organization_id text, p_unit_id text, p_media_id text, p_kind public."MediaKind",
  p_storage_key text, p_sha256 text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_id text;
BEGIN
  PERFORM public.assert_service_role();
  IF p_sha256 IS NULL OR p_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid_media_digest' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public."Unit" WHERE id=p_unit_id AND "organizationId"=p_organization_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unit_not_found' USING ERRCODE='P0002'; END IF;
  SELECT id INTO v_id FROM public."UnitMedia"
    WHERE "unitId"=p_unit_id AND kind=p_kind AND "contentSha256"=p_sha256;
  IF FOUND AND v_id<>p_media_id THEN
    -- The unadopted copy remains covered by ListingMediaDeletion.
    RETURN v_id;
  END IF;
  PERFORM public.append_listing_media(p_organization_id,p_unit_id,p_media_id,p_kind,p_storage_key);
  UPDATE public."UnitMedia" SET "contentSha256"=p_sha256
    WHERE id=p_media_id AND "unitId"=p_unit_id AND ("contentSha256" IS NULL OR "contentSha256"=p_sha256);
  IF NOT FOUND THEN RAISE EXCEPTION 'media_identity_conflict' USING ERRCODE='PT409'; END IF;
  RETURN p_media_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.append_listing_media(text,text,text,public."MediaKind",text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.append_listing_media(text,text,text,public."MediaKind",text,text) TO service_role;

CREATE TABLE public."MaintenanceUploadRecovery" (
  "storageKey" text PRIMARY KEY CHECK ("storageKey" ~ '^[^/]+/[^/]+/[^/]+/([0-9]+-|before/|after/)[a-f0-9]{64}\.(jpg|png|webp|pdf)$'),
  "notBefore" timestamptz NOT NULL,
  "claimToken" uuid,
  "removed" boolean NOT NULL DEFAULT false
);
CREATE INDEX maintenance_recovery_due ON public."MaintenanceUploadRecovery" ("notBefore");
ALTER TABLE public."MaintenanceUploadRecovery" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."MaintenanceUploadRecovery" FROM PUBLIC,anon,authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public."MaintenanceUploadRecovery" TO service_role;

-- A claim fences writers until the worker has confirmed deletion. Keep a
-- short tombstone to reject late adoptions from the two-hour upload window.
CREATE FUNCTION public.guard_maintenance_upload_recovery() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  IF OLD."claimToken" IS NOT NULL AND NEW."claimToken" IS NULL AND NOT OLD.removed THEN
    RAISE EXCEPTION 'attachment_cleanup_in_progress' USING ERRCODE='PT409';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.guard_maintenance_upload_recovery() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_maintenance_upload_recovery BEFORE UPDATE ON public."MaintenanceUploadRecovery"
  FOR EACH ROW EXECUTE FUNCTION public.guard_maintenance_upload_recovery();

CREATE FUNCTION public.adopt_maintenance_upload() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE v_claim uuid;
BEGIN
  IF NEW."storageBucket"='maintenance-files' THEN
    SELECT "claimToken" INTO v_claim FROM public."MaintenanceUploadRecovery"
      WHERE "storageKey"=NEW."storageKey" FOR UPDATE;
    IF v_claim IS NOT NULL THEN
      RAISE EXCEPTION 'attachment_cleanup_in_progress' USING ERRCODE='PT409';
    END IF;
    DELETE FROM public."MaintenanceUploadRecovery" WHERE "storageKey"=NEW."storageKey";
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.adopt_maintenance_upload() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER adopt_maintenance_upload AFTER INSERT OR UPDATE OF "storageKey","storageBucket" ON public."Document"
  FOR EACH ROW EXECUTE FUNCTION public.adopt_maintenance_upload();
COMMIT;
