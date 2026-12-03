BEGIN;

-- Use the same inclusive Swedish calendar day as occupancy and unit exports.
CREATE VIEW public.admin_current_unit_contracts WITH (security_invoker = true) AS
SELECT c.id, c."organizationId", c."unitId", c."contractNumber"
FROM public."Contract" c
LEFT JOIN LATERAL (
  SELECT min(t."effectiveEndDate") AS end_at
  FROM public."Termination" t
  WHERE t."contractId" = c.id AND t."organizationId" = c."organizationId"
    AND t.status IN ('CONFIRMED', 'INSPECTION_BOOKED', 'COMPLETED')
) confirmed_end ON true
WHERE c.status = 'ACTIVE'
  AND public.rental_period_is_current(c."startDate", c."endDate", confirmed_end.end_at);

REVOKE ALL ON public.admin_current_unit_contracts FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.admin_current_unit_contracts TO service_role;

COMMIT;
