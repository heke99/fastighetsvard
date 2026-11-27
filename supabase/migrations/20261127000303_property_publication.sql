BEGIN;

ALTER TABLE public."Property" ADD COLUMN "publiclyListed" boolean NOT NULL DEFAULT true;
ALTER TABLE public."Property" ALTER COLUMN "publiclyListed" SET DEFAULT false;
ALTER TABLE public."Property" ADD COLUMN "photoUrl" text;

CREATE OR REPLACE VIEW public.public_property_catalog
WITH (security_barrier = true) AS
SELECT
  p."id",
  b."slug" AS "brandSlug",
  p."name",
  p."address",
  p."postalCode",
  p."city",
  p."municipality",
  p."yearBuilt",
  p."yearRenovated",
  p."energyClass",
  p."status",
  (
    SELECT count(*)::integer
    FROM public."Unit" u
    WHERE u."propertyId" = p."id" AND u."status" <> 'ARCHIVED'
  ) AS "unitCount",
  p."photoUrl"
FROM public."Property" p
JOIN public."Brand" b
  ON b."id" = p."brandId" AND b."status" = 'ACTIVE'
WHERE p."publiclyListed" AND p."status" IN ('ACTIVE', 'UNDER_RENOVATION');

COMMIT;
