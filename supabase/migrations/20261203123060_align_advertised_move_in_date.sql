BEGIN;

SET LOCAL search_path = public, pg_catalog;

-- The object availability is a lower bound. Keep the requested date stored
-- and derive the effective date from current data, including older listings.
CREATE OR REPLACE VIEW public.listing_publication_readiness WITH (security_barrier = true) AS
SELECT l.id,
       l."updatedAt",
       ARRAY_REMOVE(ARRAY[
         CASE WHEN NULLIF(btrim(l.title), '') IS NULL OR NULLIF(btrim(l.description), '') IS NULL
              THEN 'listing_not_publishable' END,
         CASE WHEN b.status IS DISTINCT FROM 'ACTIVE' THEN 'listing_brand_inactive' END,
         CASE WHEN l.category NOT IN ('RENTAL', 'COMMERCIAL')
                OR u.type NOT IN ('APARTMENT','STUDENT','SHORT_TERM','COMMERCIAL','OFFICE','RETAIL','WAREHOUSE')
              THEN 'listing_category_not_public' END,
         CASE WHEN COALESCE(l.rent, u.rent) IS NULL OR COALESCE(l.rent, u.rent) <= 0
                OR COALESCE(l.rent, u.rent) = 'NaN'::numeric THEN 'listing_rent_required' END,
         CASE WHEN l."applicationDeadline" <= CURRENT_TIMESTAMP THEN 'application_deadline_passed' END,
         CASE WHEN l."applicationDeadline" <= l."publishAt" AND l."publishAt" > CURRENT_TIMESTAMP
              THEN 'listing_deadline_before_publication' END,
         CASE WHEN u.status IN ('RESERVED','CONTRACT_SENT','SOLD','RENOVATING','BLOCKED','NOT_RENTABLE','ARCHIVED')
                OR (u.status = 'RENTED' AND occupancy."currentContracts" = 0)
              THEN 'listing_unit_unavailable' END,
         CASE WHEN occupancy."blockingContracts" > 0 THEN 'unit_has_binding_contract' END,
         CASE WHEN EXISTS (
           SELECT 1 FROM public."Reservation" r
           WHERE r."unitId" = u.id AND r."organizationId" = l."organizationId" AND r.status = 'ACTIVE'
         ) THEN 'unit_already_reserved' END
       ], NULL) AS blockers,
       CASE WHEN l."publishAt" > CURRENT_TIMESTAMP THEN l."publishAt" END AS "visibleFrom",
       availability."startAt" AS "moveInDate"
FROM public."Listing" l
JOIN public."Unit" u ON u.id = l."unitId" AND u."organizationId" = l."organizationId"
JOIN public."Property" p ON p.id = u."propertyId" AND p."organizationId" = l."organizationId"
LEFT JOIN public."Brand" b ON b.id = l."brandId" AND b."organizationId" = l."organizationId"
     CROSS JOIN LATERAL ( SELECT GREATEST(l."moveInDate", u."availableFrom") AS "startAt") availability
     CROSS JOIN LATERAL ( SELECT count(*) FILTER (WHERE c.status = ANY (ARRAY['ACTIVE'::"ContractStatus", 'TERMINATED'::"ContractStatus"])) AS "currentContracts",
            count(*) FILTER (WHERE ((c.status = ANY (ARRAY['ACTIVE'::"ContractStatus", 'TERMINATED'::"ContractStatus"])) AND availability."startAt" > CURRENT_TIMESTAMP AND COALESCE(termination."endAt", c."endDate") > CURRENT_TIMESTAMP AND COALESCE(termination."endAt", c."endDate") <= availability."startAt") IS NOT TRUE) AS "blockingContracts"
           FROM "Contract" c
             LEFT JOIN LATERAL ( SELECT max(t."effectiveEndDate") AS "endAt"
                   FROM "Termination" t
                  WHERE t."contractId" = c.id AND t."organizationId" = c."organizationId" AND (t.status = ANY (ARRAY['CONFIRMED'::"TerminationStatus", 'INSPECTION_BOOKED'::"TerminationStatus"]))) termination ON true
          WHERE c."unitId" = u.id AND c."organizationId" = l."organizationId" AND (c.status = ANY (ARRAY['SENT_FOR_SIGNING'::"ContractStatus", 'PARTIALLY_SIGNED'::"ContractStatus", 'SIGNED'::"ContractStatus", 'ACTIVE'::"ContractStatus", 'TERMINATED'::"ContractStatus"]))) occupancy;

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
