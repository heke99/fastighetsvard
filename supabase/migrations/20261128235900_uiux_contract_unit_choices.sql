BEGIN;
CREATE VIEW public.contract_registration_unit_choices WITH (security_invoker = true) AS
SELECT u.id, u."organizationId", u."unitNumber", u.address, u.city, u.rent, u.deposit, u."noticePeriodMonths"
FROM public."Unit" u
WHERE NOT EXISTS (
  SELECT 1 FROM public."Contract" c
  WHERE c."organizationId" = u."organizationId" AND c."unitId" = u.id
    AND c.status IN ('ACTIVE','SIGNED','SENT_FOR_SIGNING','PARTIALLY_SIGNED')
);
REVOKE ALL ON public.contract_registration_unit_choices FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.contract_registration_unit_choices TO service_role;
COMMIT;
