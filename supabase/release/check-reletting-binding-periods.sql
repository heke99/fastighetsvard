-- Run before 20261203123160 and before considering a schema rollback.
BEGIN READ ONLY;

WITH binding AS MATERIALIZED (
  SELECT c.id, c."unitId", c."startDate", c."endDate", notice.end_day,
    LEAST(c."endDate", CASE WHEN notice.end_day >= c."startDate"::date
      THEN (notice.end_day + 1)::timestamp END) AS effective_end
  FROM public."Contract" c
  LEFT JOIN LATERAL (
    SELECT min(t."effectiveEndDate")::date AS end_day
    FROM public."Termination" t
    WHERE t."contractId" = c.id AND t."organizationId" = c."organizationId"
      AND t.status IN ('CONFIRMED', 'INSPECTION_BOOKED', 'COMPLETED')
  ) notice ON true
  WHERE c.status IN ('SENT_FOR_SIGNING', 'PARTIALLY_SIGNED', 'SIGNED', 'ACTIVE')
), periods AS MATERIALIZED (
  SELECT id, "unitId",
    CASE WHEN effective_end IS NULL OR effective_end >= "startDate"
      THEN tsrange("startDate", COALESCE(effective_end, 'infinity'::timestamp), '[)') END AS proposed,
    CASE WHEN "endDate" IS NULL OR "endDate" >= "startDate"
      THEN tsrange("startDate", COALESCE("endDate", 'infinity'::timestamp), '[)') END AS legacy
  FROM binding
)
SELECT (SELECT count(*) FROM binding) AS binding_contracts,
  (SELECT count(*) FROM binding WHERE end_day >= "startDate"::date AND ("endDate" IS NULL OR end_day < "endDate"::date)) AS shortened_by_confirmed_notice,
  (SELECT count(*) FROM binding WHERE end_day < "startDate"::date) AS invalid_confirmed_notice_dates,
  (SELECT count(*) FROM periods WHERE proposed IS NULL) AS invalid_proposed_periods,
  (SELECT count(*) FROM periods a JOIN periods b ON a.id < b.id AND a."unitId" = b."unitId" AND a.proposed && b.proposed) AS proposed_overlap_pairs,
  (SELECT count(*) FROM periods a JOIN periods b ON a.id < b.id AND a."unitId" = b."unitId" AND a.legacy && b.legacy) AS legacy_overlap_pairs;

COMMIT;
