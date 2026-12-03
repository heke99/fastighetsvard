BEGIN;

-- Keep the dashboard and worklist on the same opening rule as the public
-- application flow. Query as the staff session so the Unit policy applies.
CREATE VIEW public.admin_units_open_for_application WITH (security_invoker = true) AS
SELECT u.id, u."organizationId", u."propertyId", u."unitNumber", u."apartmentNumber",
  u.type, u.status, u.address, u."postalCode", u.city, u.rent, u.price,
  u."availableFrom", u."createdAt", u."updatedAt"
FROM public."Unit" u
WHERE EXISTS (
  SELECT 1 FROM public.published_listing_catalog listing WHERE listing."unitId" = u.id
);

REVOKE ALL ON public.admin_units_open_for_application FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.admin_units_open_for_application TO authenticated;

COMMIT;
