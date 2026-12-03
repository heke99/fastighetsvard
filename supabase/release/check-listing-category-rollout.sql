-- Run before 20261203123080 on the current catalog. Returns only counts.
BEGIN READ ONLY;

WITH mapping ("unitType", category) AS (
  VALUES ('APARTMENT', 'RENTAL'), ('STUDENT', 'RENTAL'), ('SHORT_TERM', 'RENTAL'),
    ('COMMERCIAL', 'COMMERCIAL'), ('OFFICE', 'COMMERCIAL'), ('RETAIL', 'COMMERCIAL'), ('WAREHOUSE', 'COMMERCIAL')
), mismatches AS (
  SELECT l.id, l.status, l."publishedAt",
    EXISTS (SELECT 1 FROM public.published_listing_catalog visible WHERE visible.id = l.id) AS currently_visible,
    EXISTS (SELECT 1 FROM public."ListingPublication" publication WHERE publication."listingId" = l.id) AS has_publication,
    EXISTS (SELECT 1 FROM public."Viewing" viewing WHERE viewing."listingId" = l.id) AS has_viewing,
    EXISTS (SELECT 1 FROM public."Application" application WHERE application."listingId" = l.id) AS has_application,
    EXISTS (SELECT 1 FROM public."Application" application WHERE application."listingId" = l.id
      AND application.status NOT IN ('CLOSED', 'WITHDRAWN', 'DECLINED')) AS has_active_application,
    EXISTS (SELECT 1 FROM public."Application" application
      JOIN public."Offer" offer ON offer."applicationId" = application.id
      WHERE application."listingId" = l.id AND offer.status = 'SENT') AS has_sent_offer
  FROM public."Listing" l
  JOIN public."Unit" u ON u.id = l."unitId" AND u."organizationId" = l."organizationId"
  JOIN mapping ON mapping."unitType" = u.type::text
  WHERE l.category IN ('RENTAL', 'COMMERCIAL') AND l.category::text IS DISTINCT FROM mapping.category
)
SELECT count(*) AS mismatched_listings,
  count(*) FILTER (WHERE status IN ('DRAFT', 'SCHEDULED') AND "publishedAt" IS NULL
    AND NOT (has_publication OR has_viewing OR has_application)) AS drafts_to_correct,
  count(*) FILTER (WHERE currently_visible) AS visible_listings_to_hide,
  count(*) FILTER (WHERE status <> 'COMPLETED' AND has_active_application) AS with_active_applications,
  count(*) FILTER (WHERE status <> 'COMPLETED' AND has_sent_offer) AS with_sent_offers
FROM mismatches;

COMMIT;
