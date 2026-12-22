BEGIN;
-- K66. Remove the obsolete offer grant from the canonical sales role only.
-- Leave organization-specific roles, membership and other grants untouched.
DELETE FROM public."RolePermission" AS grant_row
USING public."Role" AS role_row
WHERE grant_row."roleId" = role_row.id
  AND role_row."organizationId" IS NULL AND role_row."isSystem"
  AND role_row.slug = 'sales-manager' AND grant_row.permission LIKE 'offers:%';

UPDATE public."Role"
SET description = 'Försäljning, kommersiella objekt och visningar. Uthyrare hanterar hyreserbjudanden.',
    "updatedAt" = now()
WHERE "organizationId" IS NULL AND "isSystem" AND slug = 'sales-manager'
  AND description = 'Försäljning och kommersiella objekt.';
COMMIT;
