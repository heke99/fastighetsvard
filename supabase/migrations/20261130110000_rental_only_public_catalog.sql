BEGIN;
-- Preserve historical records and existing grants and security barrier.
SET LOCAL search_path = public, pg_catalog;
CREATE OR REPLACE VIEW public.public_property_catalog WITH (security_barrier = true) AS
SELECT p.id,
    b.slug AS "brandSlug",
    p.name,
    p.address,
    p."postalCode",
    p.city,
    p.municipality,
    p."yearBuilt",
    p."yearRenovated",
    p."energyClass",
    p.status,
    ( SELECT count(*)::integer AS count
           FROM "Unit" u
          WHERE u."propertyId" = p.id AND u.status <> 'ARCHIVED'::"UnitStatus" AND u.type IN ('APARTMENT','STUDENT','SHORT_TERM','COMMERCIAL','OFFICE','RETAIL','WAREHOUSE')) AS "unitCount",
    p."photoUrl"
   FROM "Property" p
     JOIN "Brand" b ON b.id = p."brandId" AND b.status = 'ACTIVE'::"BrandStatus"
  WHERE p."publiclyListed" AND (p.status = ANY (ARRAY['ACTIVE'::"PropertyStatus", 'UNDER_RENOVATION'::"PropertyStatus"]));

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
     LEFT JOIN LATERAL ( SELECT COALESCE(jsonb_agg(jsonb_build_object('id', um.id, 'kind', um.kind, 'url', um.url, 'caption', um.caption, 'sortOrder', um."sortOrder") ORDER BY um."sortOrder", um."createdAt", um.id), '[]'::jsonb) AS items
           FROM "UnitMedia" um
          WHERE um."unitId" = u.id) media ON true
     LEFT JOIN LATERAL ( SELECT COALESCE(jsonb_agg(jsonb_build_object('id', v.id, 'kind', v.kind, 'startsAt', v."startsAt", 'endsAt', v."endsAt", 'location', v.location, 'maxAttendees', v."maxAttendees") ORDER BY v."startsAt", v.id), '[]'::jsonb) AS items
           FROM "Viewing" v
          WHERE v."listingId" = l.id AND v."startsAt" >= CURRENT_TIMESTAMP) viewings ON true
  WHERE l.status = 'PUBLISHED'::"ListingStatus" AND (l."publishAt" IS NULL OR l."publishAt" <= CURRENT_TIMESTAMP) AND (l."applicationDeadline" IS NULL OR l."applicationDeadline" >= CURRENT_TIMESTAMP) AND (u.status <> ALL (ARRAY['RESERVED'::"UnitStatus", 'CONTRACT_SENT'::"UnitStatus", 'SOLD'::"UnitStatus", 'RENOVATING'::"UnitStatus", 'BLOCKED'::"UnitStatus", 'NOT_RENTABLE'::"UnitStatus", 'ARCHIVED'::"UnitStatus"])) AND occupancy."blockingContracts" = 0 AND (u.status <> 'RENTED'::"UnitStatus" OR occupancy."currentContracts" > 0) AND NOT (EXISTS ( SELECT 1
           FROM "Reservation" r
          WHERE r."unitId" = u.id AND r."organizationId" = l."organizationId" AND r.status = 'ACTIVE'::text)) AND u.type IN ('APARTMENT','STUDENT','SHORT_TERM','COMMERCIAL','OFFICE','RETAIL','WAREHOUSE') AND l.category IN ('RENTAL','COMMERCIAL');

CREATE OR REPLACE VIEW public.upcoming_unit_catalog WITH (security_barrier = true) AS
SELECT u.id,
    b.slug AS "brandSlug",
    u."unitNumber",
    u.type AS "unitType",
    u.address,
    u."postalCode",
    u.city,
    u.area,
    u.rooms,
    u."livingArea",
    u."availableFrom"
   FROM "Unit" u
     JOIN "Property" p ON p.id = u."propertyId" AND p."publiclyListed" AND (p.status = ANY (ARRAY['ACTIVE'::"PropertyStatus", 'UNDER_RENOVATION'::"PropertyStatus"]))
     JOIN "Brand" b ON b."organizationId" = u."organizationId" AND b."isPrimary" = true AND b.status = 'ACTIVE'::"BrandStatus"
  WHERE u.status = 'UPCOMING'::"UnitStatus" AND NOT (EXISTS ( SELECT 1
           FROM "Contract" c
             JOIN "Termination" t ON t."contractId" = c.id AND t."organizationId" = c."organizationId"
          WHERE c."organizationId" = u."organizationId" AND c."unitId" = u.id AND c.status = 'ACTIVE'::"ContractStatus" AND t.status = 'REQUESTED'::"TerminationStatus")) AND u.type IN ('APARTMENT','STUDENT','SHORT_TERM','COMMERCIAL','OFFICE','RETAIL','WAREHOUSE');

COMMIT;
