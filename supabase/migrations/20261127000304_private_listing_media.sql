BEGIN;

UPDATE storage.buckets SET public = false WHERE id = 'listing-media';

DROP POLICY IF EXISTS "public_listing_media_read" ON storage.objects;
DROP POLICY IF EXISTS "public_property_media_read" ON storage.objects;
DROP POLICY IF EXISTS "listing_media_staff_insert" ON storage.objects;
DROP POLICY IF EXISTS "listing_media_staff_update" ON storage.objects;
DROP POLICY IF EXISTS "listing_media_staff_delete" ON storage.objects;

GRANT SELECT ON public.published_listing_catalog TO service_role;

UPDATE public."UnitMedia"
SET "url" = '/api/media/annons/' || "id"
WHERE "storageKey" IS NOT NULL;

-- Canonicalize older application instances' writes during a rolling deployment.
CREATE FUNCTION public.set_managed_listing_media_url()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp
AS $function$
BEGIN
  IF NEW."storageKey" IS NOT NULL THEN
    NEW."url" := '/api/media/annons/' || NEW."id";
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.set_managed_listing_media_url() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER managed_listing_media_url BEFORE INSERT OR UPDATE OF "storageKey", "url" ON public."UnitMedia"
FOR EACH ROW EXECUTE FUNCTION public.set_managed_listing_media_url();

COMMIT;
