BEGIN;
SET LOCAL search_path=public,pg_catalog;
ALTER TABLE public."UnitMedia" ADD COLUMN "listingExclusive" boolean NOT NULL DEFAULT false;
ALTER TABLE public."UnitMedia" ADD CONSTRAINT unit_media_unit_identity_unique UNIQUE(id,"unitId");
ALTER TABLE public."Listing" ADD CONSTRAINT listing_unit_identity_unique UNIQUE(id,"unitId");
CREATE TABLE public."ListingMedia" (
 id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
 "listingId" text NOT NULL, "mediaId" text NOT NULL, "unitId" text NOT NULL,
 caption text, "sortOrder" integer NOT NULL DEFAULT 0, "createdAt" timestamptz NOT NULL DEFAULT now(),
 UNIQUE("listingId","mediaId"),
 FOREIGN KEY("listingId","unitId") REFERENCES public."Listing"(id,"unitId") ON DELETE CASCADE,
 FOREIGN KEY("mediaId","unitId") REFERENCES public."UnitMedia"(id,"unitId") ON DELETE CASCADE
);
CREATE INDEX listing_media_media_idx ON public."ListingMedia"("mediaId");
ALTER TABLE public."ListingMedia" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."ListingMedia" FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public."ListingMedia" TO service_role;
INSERT INTO public."ListingMedia"("listingId","mediaId","unitId",caption,"sortOrder","createdAt")
 SELECT l.id,m.id,m."unitId",m.caption,m."sortOrder",m."createdAt" FROM public."Listing" l JOIN public."UnitMedia" m ON m."unitId"=l."unitId";
CREATE FUNCTION public.seed_listing_gallery() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 INSERT INTO public."ListingMedia"("listingId","mediaId","unitId",caption,"sortOrder","createdAt")
 SELECT NEW.id,m.id,m."unitId",m.caption,m."sortOrder",m."createdAt" FROM public."UnitMedia" m WHERE m."unitId"=NEW."unitId" AND NOT m."listingExclusive" ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.seed_listing_gallery() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER seed_listing_gallery AFTER INSERT ON public."Listing" FOR EACH ROW EXECUTE FUNCTION public.seed_listing_gallery();
CREATE FUNCTION public.seed_legacy_unit_gallery() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NOT NEW."listingExclusive" THEN
 INSERT INTO public."ListingMedia"("listingId","mediaId","unitId",caption,"sortOrder","createdAt")
 SELECT l.id,NEW.id,NEW."unitId",NEW.caption,NEW."sortOrder",NEW."createdAt" FROM public."Listing" l WHERE l."unitId"=NEW."unitId" ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.seed_legacy_unit_gallery() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER seed_legacy_unit_gallery AFTER INSERT ON public."UnitMedia" FOR EACH ROW EXECUTE FUNCTION public.seed_legacy_unit_gallery();
CREATE FUNCTION public.cleanup_exclusive_listing_media() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 DELETE FROM public."UnitMedia" m WHERE m.id=OLD."mediaId" AND m."listingExclusive" AND NOT EXISTS(SELECT 1 FROM public."ListingMedia" lm WHERE lm."mediaId"=m.id);
 RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.cleanup_exclusive_listing_media() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER cleanup_exclusive_listing_media AFTER DELETE ON public."ListingMedia" FOR EACH ROW EXECUTE FUNCTION public.cleanup_exclusive_listing_media();
CREATE OR REPLACE FUNCTION public.append_listing_media_for_listing(
  p_organization_id text, p_unit_id text, p_listing_id text, p_media_id text, p_kind public."MediaKind", p_storage_key text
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

  PERFORM 1 FROM public."Listing" WHERE id=p_listing_id AND "unitId"=p_unit_id AND "organizationId"=p_organization_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'listing_not_found' USING ERRCODE='P0002'; END IF;
  SELECT * INTO pending FROM public."ListingMediaDeletion" WHERE "storageKey"=p_storage_key FOR UPDATE;
  IF FOUND AND pending."claimToken" IS NOT NULL THEN
    RAISE EXCEPTION 'media_cleanup_started' USING ERRCODE='PT409';
  END IF;
  SELECT * INTO existing FROM public."UnitMedia" WHERE id=p_media_id;
  IF FOUND THEN
    IF existing."unitId" IS DISTINCT FROM p_unit_id OR existing.kind IS DISTINCT FROM p_kind
       OR existing."storageKey" IS DISTINCT FROM p_storage_key OR NOT EXISTS (SELECT 1 FROM public."ListingMedia" WHERE "listingId"=p_listing_id AND "mediaId"=p_media_id) THEN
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
  INSERT INTO public."UnitMedia"(id,"unitId",kind,url,"storageKey","sortOrder","listingExclusive")
    SELECT p_media_id,p_unit_id,p_kind,'/api/media/annons/'||p_media_id,p_storage_key,
      COALESCE(MAX("sortOrder"),-1)+1,true FROM public."UnitMedia" WHERE "unitId"=p_unit_id;
  INSERT INTO public."ListingMedia"("listingId","mediaId","unitId","sortOrder")
    SELECT p_listing_id,p_media_id,p_unit_id,COALESCE(MAX("sortOrder"),-1)+1 FROM public."ListingMedia" WHERE "listingId"=p_listing_id;
  DELETE FROM public."ListingMediaDeletion" WHERE "storageKey"=p_storage_key;
END;
$function$;
REVOKE ALL ON FUNCTION public.append_listing_media_for_listing(text,text,text,text,public."MediaKind",text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.append_listing_media_for_listing(text,text,text,text,public."MediaKind",text) TO service_role;


CREATE OR REPLACE FUNCTION public.create_admin_listing_once(
  p_organization_id text, p_actor_user_id text, p_operation_id text,
  p_unit_id text, p_slug text, p_values jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, extensions, pg_temp
AS $function$
DECLARE
  v_claim record;
  v_rent numeric;
  v_price numeric;
  v_available_from timestamp;
  v_values jsonb;
  v_created jsonb;
BEGIN
  PERFORM public.assert_service_role();
  IF p_operation_id IS NULL OR p_operation_id !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    OR jsonb_typeof(p_values) IS DISTINCT FROM 'object' OR nullif(p_slug, '') IS NULL
  THEN RAISE EXCEPTION 'invalid_listing_creation' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public."User" WHERE id=p_actor_user_id
    AND "organizationId"=p_organization_id AND "isActive") THEN
    RAISE EXCEPTION 'catalog_actor_inactive' USING ERRCODE='42501';
  END IF;

  -- The candidate slug and current Unit defaults are derived values. They must
  -- not turn a replay into a changed request after another catalog edit.
  SELECT * INTO v_claim FROM public.claim_idempotent_operation(
    p_organization_id, 'user', p_actor_user_id, 'admin_listing_create', p_operation_id,
    encode(digest(convert_to(jsonb_build_array(p_unit_id,p_values)::text,'UTF8'),'sha256'),'hex'),120);
  IF v_claim."isReplay" THEN RETURN v_claim."responseBody"; END IF;

  SELECT rent, price, "availableFrom" INTO v_rent, v_price, v_available_from
    FROM public."Unit" WHERE id=p_unit_id AND "organizationId"=p_organization_id FOR KEY SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'catalog_unit_not_found' USING ERRCODE='P0002'; END IF;
  v_values := p_values || jsonb_build_object(
    'unitId',p_unit_id,'slug',p_slug,
    'rent',COALESCE(NULLIF(p_values->'rent','null'::jsonb),to_jsonb(v_rent)),
    'price',COALESCE(NULLIF(p_values->'price','null'::jsonb),to_jsonb(v_price)),
    'moveInDate',COALESCE(NULLIF(p_values->'moveInDate','null'::jsonb),to_jsonb(v_available_from)));
  IF p_values->>'copySourceId' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public."Listing" WHERE id=p_values->>'copySourceId' AND "unitId"=p_unit_id AND "organizationId"=p_organization_id) THEN
    RAISE EXCEPTION 'copy_source_not_found' USING ERRCODE='P0002';
  END IF;
  v_created := public.create_audited_admin_catalog_record(p_organization_id,p_actor_user_id,'listing',v_values);
  IF p_values->>'copySourceId' IS NOT NULL THEN
    DELETE FROM public."ListingMedia" WHERE "listingId"=v_created->>'id';
    INSERT INTO public."ListingMedia"("listingId","mediaId","unitId",caption,"sortOrder")
      SELECT v_created->>'id',"mediaId","unitId",caption,"sortOrder" FROM public."ListingMedia" WHERE "listingId"=p_values->>'copySourceId';
  END IF;
  PERFORM public.complete_idempotent_operation(v_claim."recordId",201,v_created);
  RETURN v_created;
END;
$function$;
REVOKE ALL ON FUNCTION public.create_admin_listing_once(text,text,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_admin_listing_once(text,text,text,text,text,jsonb) TO service_role;


CREATE FUNCTION public.edit_listing_media_gallery(p_organization_id text,p_user_id text,p_listing_id text,p_action text,p_values jsonb) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_unit text; v_media text:=p_values->>'mediaId'; actual text[]; requested text[]; expected text[];
BEGIN
 PERFORM public.assert_service_role();
 IF NOT EXISTS(SELECT 1 FROM public."User" WHERE id=p_user_id AND "organizationId"=p_organization_id AND "isActive") THEN RETURN false; END IF;
 SELECT "unitId" INTO v_unit FROM public."Listing" WHERE id=p_listing_id AND "organizationId"=p_organization_id;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM public."Unit" WHERE id=v_unit AND "organizationId"=p_organization_id FOR UPDATE;
 PERFORM 1 FROM public."Listing" WHERE id=p_listing_id AND "unitId"=v_unit AND "organizationId"=p_organization_id FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 IF p_action='reorder' THEN
   SELECT COALESCE(array_agg("mediaId" ORDER BY "sortOrder","createdAt","mediaId"),ARRAY[]::text[]) INTO actual FROM public."ListingMedia" WHERE "listingId"=p_listing_id;
   SELECT ARRAY(SELECT jsonb_array_elements_text(p_values->'expectedIds')) INTO expected;
   SELECT ARRAY(SELECT jsonb_array_elements_text(p_values->'mediaIds')) INTO requested;
   IF actual IS DISTINCT FROM expected OR cardinality(actual)<>cardinality(requested) OR NOT(actual @> requested AND requested @> actual) THEN RAISE EXCEPTION 'gallery_changed' USING ERRCODE='PT409'; END IF;
   UPDATE public."ListingMedia" lm SET "sortOrder"=s.n-1 FROM unnest(requested) WITH ORDINALITY s(mid,n) WHERE lm."listingId"=p_listing_id AND lm."mediaId"=s.mid;
 ELSE
   IF NOT EXISTS(SELECT 1 FROM public."ListingMedia" WHERE "listingId"=p_listing_id AND "mediaId"=v_media) THEN RETURN false; END IF;
   IF p_action='caption' THEN
     IF length(p_values->>'caption')>500 THEN RETURN false; END IF;
     UPDATE public."ListingMedia" SET caption=p_values->>'caption' WHERE "listingId"=p_listing_id AND "mediaId"=v_media;
   ELSIF p_action='cover' THEN
     IF NOT EXISTS(SELECT 1 FROM public."UnitMedia" WHERE id=v_media AND kind='IMAGE') THEN RETURN false; END IF;
     WITH ordered AS (SELECT id,row_number() OVER (ORDER BY ("mediaId"=v_media) DESC,"sortOrder","createdAt","mediaId")-1 AS n FROM public."ListingMedia" WHERE "listingId"=p_listing_id)
     UPDATE public."ListingMedia" lm SET "sortOrder"=ordered.n FROM ordered WHERE lm.id=ordered.id;
   ELSIF p_action='remove' THEN
     DELETE FROM public."ListingMedia" WHERE "listingId"=p_listing_id AND "mediaId"=v_media;
   ELSE RETURN false;
   END IF;
 END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.edit_listing_media_gallery(text,text,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.edit_listing_media_gallery(text,text,text,text,jsonb) TO service_role;
CREATE OR REPLACE VIEW public.published_listing_catalog WITH (security_barrier = true) AS
SELECT l.id,
    l.slug,
    l.title,
    l.description,
    l.category,
    l."publishedAt",
    l."applicationDeadline",
    l."moveInDate",
    COALESCE(l.rent, u.rent) AS rent,
    COALESCE(l.price, u.price) AS price,
    l."contactName",
    l."contactEmail",
    l."contactPhone",
    l."seoTitle",
    l."seoDescription",
    l.featured,
    b.slug AS "brandSlug",
    u.id AS "unitId",
    u."unitNumber",
    u."apartmentNumber",
    u.type AS "unitType",
    u.address,
    u."postalCode",
    u.city,
    u.area,
    u."floorLevel",
    u.rooms,
    u."livingArea",
    u."secondaryArea",
    u.rent AS "unitRent",
    u.price AS "unitPrice",
    u."operatingCost",
    u.deposit,
    u."availableFrom",
    u."noticePeriodMonths",
    u."hasElevator",
    u."hasBalcony",
    u."hasPatio",
    u."hasStorage",
    false AS "hasParking",
    u.furnished,
    u.accessible,
    u."petsAllowed",
    u."internetIncluded",
    u."tvIncluded",
    u."heatingIncluded",
    u."waterIncluded",
    u."electricityIncluded",
    u."shortTermAllowed",
    u."seniorHousing",
    u."studentHousing",
    p.name AS "propertyName",
    p."energyClass",
    p."yearBuilt",
    media.items AS media,
    viewings.items AS viewings,
    lower(concat_ws(' '::text, l.title, u.address, u.area, u.city)) AS "searchText",
    p.id AS "propertyId"
   FROM "Listing" l
     JOIN "Brand" b ON b.id = l."brandId" AND b.status = 'ACTIVE'::"BrandStatus"
     JOIN "Unit" u ON u.id = l."unitId"
     JOIN "Property" p ON p.id = u."propertyId"
     CROSS JOIN LATERAL ( SELECT COALESCE(l."moveInDate", u."availableFrom") AS "startAt") availability
     CROSS JOIN LATERAL ( SELECT count(*) FILTER (WHERE c.status = ANY (ARRAY['ACTIVE'::"ContractStatus", 'TERMINATED'::"ContractStatus"])) AS "currentContracts",
            count(*) FILTER (WHERE ((c.status = ANY (ARRAY['ACTIVE'::"ContractStatus", 'TERMINATED'::"ContractStatus"])) AND availability."startAt" > CURRENT_TIMESTAMP AND COALESCE(termination."endAt", c."endDate") > CURRENT_TIMESTAMP AND COALESCE(termination."endAt", c."endDate") <= availability."startAt") IS NOT TRUE) AS "blockingContracts"
           FROM "Contract" c
             LEFT JOIN LATERAL ( SELECT max(t."effectiveEndDate") AS "endAt"
                   FROM "Termination" t
                  WHERE t."contractId" = c.id AND t."organizationId" = c."organizationId" AND (t.status = ANY (ARRAY['CONFIRMED'::"TerminationStatus", 'INSPECTION_BOOKED'::"TerminationStatus"]))) termination ON true
          WHERE c."unitId" = u.id AND c."organizationId" = l."organizationId" AND (c.status = ANY (ARRAY['SENT_FOR_SIGNING'::"ContractStatus", 'PARTIALLY_SIGNED'::"ContractStatus", 'SIGNED'::"ContractStatus", 'ACTIVE'::"ContractStatus", 'TERMINATED'::"ContractStatus"]))) occupancy
     LEFT JOIN LATERAL ( SELECT COALESCE(jsonb_agg(jsonb_build_object('id', um.id, 'kind', um.kind, 'url', um.url, 'caption', lm.caption, 'sortOrder', lm."sortOrder") ORDER BY lm."sortOrder", lm."createdAt", lm."mediaId"), '[]'::jsonb) AS items
           FROM "ListingMedia" lm JOIN "UnitMedia" um ON um.id=lm."mediaId" AND um."unitId"=lm."unitId"
          WHERE lm."listingId" = l.id) media ON true
     LEFT JOIN LATERAL ( SELECT COALESCE(jsonb_agg(jsonb_build_object('id', v.id, 'kind', v.kind, 'startsAt', v."startsAt", 'endsAt', v."endsAt", 'location', v.location, 'maxAttendees', v."maxAttendees") ORDER BY v."startsAt", v.id), '[]'::jsonb) AS items
           FROM "Viewing" v
          WHERE v."listingId" = l.id AND v."startsAt" >= CURRENT_TIMESTAMP) viewings ON true
  WHERE l.status = 'PUBLISHED'::"ListingStatus" AND (l."publishAt" IS NULL OR l."publishAt" <= CURRENT_TIMESTAMP) AND (l."applicationDeadline" IS NULL OR l."applicationDeadline" >= CURRENT_TIMESTAMP) AND (u.status <> ALL (ARRAY['RESERVED'::"UnitStatus", 'CONTRACT_SENT'::"UnitStatus", 'SOLD'::"UnitStatus", 'RENOVATING'::"UnitStatus", 'BLOCKED'::"UnitStatus", 'NOT_RENTABLE'::"UnitStatus", 'ARCHIVED'::"UnitStatus"])) AND occupancy."blockingContracts" = 0 AND (u.status <> 'RENTED'::"UnitStatus" OR occupancy."currentContracts" > 0) AND NOT (EXISTS ( SELECT 1
           FROM "Reservation" r
          WHERE r."unitId" = u.id AND r."organizationId" = l."organizationId" AND r.status = 'ACTIVE'::text)) AND u.type IN ('APARTMENT','STUDENT','SHORT_TERM','COMMERCIAL','OFFICE','RETAIL','WAREHOUSE') AND l.category IN ('RENTAL','COMMERCIAL');
COMMIT;
