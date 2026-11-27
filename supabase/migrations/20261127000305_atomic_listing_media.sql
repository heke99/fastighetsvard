BEGIN;

CREATE TABLE public."ListingMediaDeletion" (
  "storageKey" text PRIMARY KEY,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "attempts" integer NOT NULL DEFAULT 0
);
ALTER TABLE public."ListingMediaDeletion" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."ListingMediaDeletion" FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public."ListingMediaDeletion" TO service_role;

CREATE FUNCTION public.queue_listing_media_deletion()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
BEGIN
  IF OLD."storageKey" IS NOT NULL THEN
    INSERT INTO public."ListingMediaDeletion" ("storageKey") VALUES (OLD."storageKey")
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN OLD;
END;
$function$;
REVOKE ALL ON FUNCTION public.queue_listing_media_deletion() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER listing_media_deletion_queue AFTER DELETE ON public."UnitMedia"
FOR EACH ROW EXECUTE FUNCTION public.queue_listing_media_deletion();

CREATE FUNCTION public.append_listing_media(
  p_organization_id text, p_unit_id text, p_media_id text, p_kind public."MediaKind", p_storage_key text
) RETURNS void LANGUAGE plpgsql SET search_path = public, pg_temp
AS $function$
BEGIN
  PERFORM 1 FROM public."Unit"
  WHERE "id" = p_unit_id AND "organizationId" = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unit_not_found' USING ERRCODE = 'P0002'; END IF;

  INSERT INTO public."UnitMedia" ("id", "unitId", "kind", "url", "storageKey", "sortOrder")
  SELECT p_media_id, p_unit_id, p_kind, '/api/media/annons/' || p_media_id, p_storage_key,
    COALESCE(MAX("sortOrder"), -1) + 1
  FROM public."UnitMedia" WHERE "unitId" = p_unit_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.append_listing_media(text,text,text,public."MediaKind",text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.append_listing_media(text,text,text,public."MediaKind",text) TO service_role;

CREATE FUNCTION public.set_listing_media_cover(p_organization_id text, p_unit_id text, p_media_id text)
RETURNS boolean LANGUAGE plpgsql SET search_path = public, pg_temp
AS $function$
BEGIN
  PERFORM 1 FROM public."Unit"
  WHERE "id" = p_unit_id AND "organizationId" = p_organization_id FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public."UnitMedia" WHERE "unitId" = p_unit_id AND "id" = p_media_id AND "kind" = 'IMAGE'
  ) THEN RETURN false; END IF;

  WITH positions AS (
    SELECT "id", (row_number() OVER (ORDER BY ("id" = p_media_id) DESC, "sortOrder", "createdAt", "id") - 1)::integer AS pos
    FROM public."UnitMedia" WHERE "unitId" = p_unit_id
  )
  UPDATE public."UnitMedia" m SET "sortOrder" = p.pos FROM positions p
  WHERE m."id" = p."id" AND m."sortOrder" <> p.pos;

  RETURN true;
END;
$function$;
REVOKE ALL ON FUNCTION public.set_listing_media_cover(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_listing_media_cover(text,text,text) TO service_role;

COMMIT;
