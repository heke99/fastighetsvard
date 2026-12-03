BEGIN;

-- A confirmed end date is the previous tenant's last day of the inclusive
-- rental period. The owner's later planned availability remains a lower bound.
CREATE VIEW public.rental_unit_availability AS
SELECT u.id, u."organizationId", GREATEST(u."availableFrom", (
  SELECT (max(LEAST(c."endDate", notice."endAt"))::date + 1)::timestamp
  FROM public."Contract" c
  JOIN LATERAL (
    SELECT min(t."effectiveEndDate") AS "endAt"
    FROM public."Termination" t
    WHERE t."contractId" = c.id AND t."organizationId" = c."organizationId"
      AND t.status IN ('CONFIRMED', 'INSPECTION_BOOKED', 'COMPLETED')
  ) notice ON notice."endAt" IS NOT NULL
  WHERE c."unitId" = u.id AND c."organizationId" = u."organizationId" AND c.status = 'ACTIVE'
))::timestamp(3) AS "availableFrom"
FROM public."Unit" u;
REVOKE ALL ON public.rental_unit_availability FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.rental_unit_availability TO service_role;

CREATE OR REPLACE VIEW public.upcoming_unit_catalog WITH (security_barrier = true) AS
SELECT u.id, b.slug AS "brandSlug", u."unitNumber", u.type AS "unitType",
  u.address, u."postalCode", u.city, u.area, u.rooms, u."livingArea", dates."availableFrom"
FROM public."Unit" u
JOIN public.rental_unit_availability dates ON dates.id = u.id AND dates."organizationId" = u."organizationId"
JOIN public."Property" p ON p.id = u."propertyId" AND p."organizationId" = u."organizationId"
  AND p."publiclyListed" AND p.status IN ('ACTIVE', 'UNDER_RENOVATION')
JOIN public."Brand" b ON b."organizationId" = u."organizationId" AND b."isPrimary" AND b.status = 'ACTIVE'
JOIN public.listing_unit_categories mapping ON mapping."unitType" = u.type
WHERE u.status = 'UPCOMING' AND NOT EXISTS (
  SELECT 1 FROM public."Contract" c
  JOIN public."Termination" t ON t."contractId" = c.id AND t."organizationId" = c."organizationId"
  WHERE c."organizationId" = u."organizationId" AND c."unitId" = u.id
    AND c.status = 'ACTIVE' AND t.status = 'REQUESTED'
);

-- Apply the corrected lower bound when the object has a planned handover.
-- An independent early listing date still needs an object handover plan.
CREATE OR REPLACE VIEW public.listing_publication_readiness WITH (security_barrier = true) AS
SELECT l.id,
       l."updatedAt",
       ARRAY_REMOVE(ARRAY[
         CASE WHEN NULLIF(btrim(l.title), '') IS NULL OR NULLIF(btrim(l.description), '') IS NULL
              THEN 'listing_not_publishable' END,
         CASE WHEN b.status IS DISTINCT FROM 'ACTIVE' THEN 'listing_brand_inactive' END,
         CASE WHEN l.category NOT IN ('RENTAL', 'COMMERCIAL')
                OR mapping.category IS NULL THEN 'listing_category_not_public'
              WHEN l.category IS DISTINCT FROM mapping.category THEN 'listing_category_mismatch' END,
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
       availability."startAt"::timestamp(3) AS "moveInDate"
FROM public."Listing" l
JOIN public."Unit" u ON u.id = l."unitId" AND u."organizationId" = l."organizationId"
LEFT JOIN public.listing_unit_categories mapping ON mapping."unitType" = u.type
JOIN public."Property" p ON p.id = u."propertyId" AND p."organizationId" = l."organizationId"
LEFT JOIN public."Brand" b ON b.id = l."brandId" AND b."organizationId" = l."organizationId"
JOIN public.rental_unit_availability dates ON dates.id = u.id AND dates."organizationId" = u."organizationId"
     CROSS JOIN LATERAL ( SELECT GREATEST(l."moveInDate",
              CASE WHEN u."availableFrom" IS NOT NULL THEN dates."availableFrom" END) AS "startAt") availability
     CROSS JOIN LATERAL ( SELECT count(*) FILTER (WHERE c.status = ANY (ARRAY['ACTIVE'::"ContractStatus", 'TERMINATED'::"ContractStatus"])) AS "currentContracts",
            count(*) FILTER (WHERE (c.status IN ('ACTIVE', 'TERMINATED')
              AND availability."startAt"::date > (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date
              AND LEAST(c."endDate", termination."endAt")::date >= (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Stockholm')::date
              AND LEAST(c."endDate", termination."endAt")::date < availability."startAt"::date) IS NOT TRUE) AS "blockingContracts"
           FROM "Contract" c
             LEFT JOIN LATERAL ( SELECT min(t."effectiveEndDate") AS "endAt"
                   FROM "Termination" t
                  WHERE t."contractId" = c.id AND t."organizationId" = c."organizationId" AND t.status IN ('CONFIRMED', 'INSPECTION_BOOKED', 'COMPLETED')) termination ON true
          WHERE c."unitId" = u.id AND c."organizationId" = l."organizationId" AND (c.status = ANY (ARRAY['SENT_FOR_SIGNING'::"ContractStatus", 'PARTIALLY_SIGNED'::"ContractStatus", 'SIGNED'::"ContractStatus", 'ACTIVE'::"ContractStatus", 'TERMINATED'::"ContractStatus"]))) occupancy;

COMMIT;
