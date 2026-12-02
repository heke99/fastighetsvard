BEGIN;

ALTER TABLE public."Favorite" ADD COLUMN "publicLabel" text;
CREATE INDEX "Favorite_person_page" ON public."Favorite" ("personId", "createdAt" DESC, id);

-- Legacy favorites may only take a label from the currently public catalog.
UPDATE public."Favorite" f
SET "publicLabel" = left(btrim(visible.title), 120)
FROM public."Listing" l
JOIN public.published_listing_catalog visible ON visible.id = l.id
WHERE f."listingId" = l.id AND f."organizationId" = l."organizationId";

CREATE FUNCTION public.capture_favorite_public_label()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  SELECT left(btrim(visible.title), 120) INTO NEW."publicLabel"
  FROM public.published_listing_catalog visible
  JOIN public."Listing" l ON l.id = visible.id
  WHERE visible.id = NEW."listingId" AND l."organizationId" = NEW."organizationId";
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.capture_favorite_public_label() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.capture_favorite_public_label() TO service_role;
CREATE TRIGGER favorite_public_label BEFORE INSERT ON public."Favorite"
FOR EACH ROW EXECUTE FUNCTION public.capture_favorite_public_label();

COMMIT;
