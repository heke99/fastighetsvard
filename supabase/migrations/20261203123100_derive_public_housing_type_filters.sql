BEGIN;

SET LOCAL search_path = public, pg_catalog;

-- Keep the optional flags for other object types and include the types
-- that already identify these categories in the standard owner form.
CREATE OR REPLACE VIEW public.published_listing_catalog WITH (security_barrier = true) AS
SELECT l.id,
    l.slug,
    l.title,
    l.description,
    l.category,
    l."publishedAt",
    l."applicationDeadline",
    readiness."moveInDate",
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
    (u."shortTermAllowed" OR u.type = 'SHORT_TERM') AS "shortTermAllowed",
    u."seniorHousing",
    (u."studentHousing" OR u.type = 'STUDENT') AS "studentHousing",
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
     JOIN public.listing_publication_readiness readiness ON readiness.id = l.id
     LEFT JOIN LATERAL ( SELECT COALESCE(jsonb_agg(jsonb_build_object('id', um.id, 'kind', um.kind, 'url', um.url, 'caption', um.caption, 'sortOrder', um."sortOrder") ORDER BY um."sortOrder", um."createdAt", um.id), '[]'::jsonb) AS items
           FROM "UnitMedia" um
          WHERE um."unitId" = u.id) media ON true
     LEFT JOIN LATERAL ( SELECT COALESCE(jsonb_agg(jsonb_build_object('id', v.id, 'kind', v.kind, 'startsAt', v."startsAt", 'endsAt', v."endsAt", 'location', v.location, 'maxAttendees', v."maxAttendees") ORDER BY v."startsAt", v.id), '[]'::jsonb) AS items
           FROM "Viewing" v
          WHERE v."listingId" = l.id AND v."startsAt" >= CURRENT_TIMESTAMP AND v."cancelledAt" IS NULL) viewings ON true
  WHERE l.status = 'PUBLISHED'
    AND cardinality(readiness.blockers) = 0
    AND readiness."visibleFrom" IS NULL;

COMMIT;
