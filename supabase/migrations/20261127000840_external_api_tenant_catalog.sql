BEGIN;

CREATE VIEW public.api_tenant_catalog WITH (security_invoker = true) AS
SELECT
  p.id, p."organizationId", p."firstName", p."lastName", p.email, p.phone,
  p."isCompany", p."companyName", p.address, p."postalCode", p.city, p.country,
  p."createdAt", p."updatedAt",
  EXISTS (
    SELECT 1
    FROM public."ContractParty" cp
    JOIN public."Contract" c ON c.id = cp."contractId"
    WHERE cp."personId" = p.id
      AND cp.role IN ('TENANT', 'CO_TENANT')
      AND c."organizationId" = p."organizationId"
      AND c.status = 'ACTIVE'
      AND c."startDate"::date <= (now() AT TIME ZONE 'Europe/Stockholm')::date
      AND (c."endDate" IS NULL OR c."endDate"::date >= (now() AT TIME ZONE 'Europe/Stockholm')::date)
  ) AS "hasActiveContract"
FROM public."Person" p
WHERE EXISTS (
  SELECT 1 FROM public."PersonRole" pr
  WHERE pr."personId" = p.id AND pr.role = 'TENANT'
) OR EXISTS (
  SELECT 1
  FROM public."ContractParty" cp
  JOIN public."Contract" c ON c.id = cp."contractId"
  WHERE cp."personId" = p.id AND cp.role IN ('TENANT', 'CO_TENANT')
    AND c."organizationId" = p."organizationId"
);

REVOKE ALL ON public.api_tenant_catalog FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.api_tenant_catalog TO service_role;

COMMIT;
