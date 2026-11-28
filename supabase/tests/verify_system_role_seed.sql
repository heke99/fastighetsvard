\set ON_ERROR_STOP on

-- Local/CI regression. Every fixture and seed write is rolled back.
BEGIN;
SET LOCAL search_path = public, extensions, pg_temp;

CREATE TEMP TABLE _seed_existing_role_ids ON COMMIT DROP AS
SELECT "id", "slug" FROM public."Role"
WHERE "organizationId" IS NULL AND "isSystem";

INSERT INTO public."Organization" ("id", "name", "legalName", "updatedAt")
VALUES ('seed-regression-org', 'Synthetic seed regression', 'Synthetic seed regression AB', now());
INSERT INTO public."Role" ("id", "organizationId", "name", "slug", "description", "isSystem", "updatedAt")
VALUES
  ('seed-regression-custom-org', 'seed-regression-org', 'Custom owner label', 'superadmin', 'Custom organization role', false, now()),
  ('seed-regression-custom-global', NULL, 'Custom global label', 'seed-regression-custom', 'Outside the canonical set', false, now());
INSERT INTO public."RolePermission" ("id", "roleId", "permission")
VALUES
  ('seed-regression-custom-org-permission', 'seed-regression-custom-org', 'reports:read'),
  ('seed-regression-custom-global-permission', 'seed-regression-custom-global', 'documents:read');

UPDATE public."Role"
SET "name" = 'Stale owner label', "description" = NULL, "isSystem" = false
WHERE "organizationId" IS NULL AND "slug" = 'superadmin';
UPDATE public."Role"
SET "description" = 'Stale read-only owner description'
WHERE "organizationId" IS NULL AND "slug" = 'property-owner';
DELETE FROM public."RolePermission" permission
USING public."Role" role
WHERE permission."roleId" = role.id AND role."organizationId" IS NULL
  AND role.slug = 'property-owner' AND permission.permission = 'offers:create';
INSERT INTO public."RolePermission" ("id", "roleId", "permission")
SELECT 'seed-regression-obsolete-grant', id, 'users:*'
FROM public."Role" WHERE "organizationId" IS NULL AND slug = 'property-owner';

\ir ../seed.sql

DO $assert_seed_repair$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public."Role"
    WHERE "organizationId" IS NULL AND slug = 'superadmin'
      AND name = 'Ägare / superadmin'
      AND description = 'Full ägarbehörighet i hela FaddeBo, inklusive personal och roller.'
      AND "isSystem"
  ) THEN RAISE EXCEPTION 'Seed must restore current owner metadata'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public."Role"
    WHERE "organizationId" IS NULL AND slug = 'property-owner'
      AND description = 'Hanterar annonser, ansökningar och erbjudanden samt läser förvaltningsunderlag.'
  ) THEN RAISE EXCEPTION 'Seed must retain the operational property-owner description'; END IF;

  IF EXISTS (
    SELECT 1 FROM _seed_existing_role_ids original
    LEFT JOIN public."Role" current ON current.id = original.id
      AND current.slug = original.slug AND current."organizationId" IS NULL
    WHERE current.id IS NULL
  ) THEN RAISE EXCEPTION 'Seed must preserve existing system-role ids'; END IF;

  IF EXISTS (
    SELECT 1 FROM public."RolePermission" permission
    JOIN public."Role" role ON role.id = permission."roleId"
    WHERE role."organizationId" IS NULL AND role.slug = 'property-owner'
      AND permission.permission = 'users:*'
  ) THEN RAISE EXCEPTION 'Seed must remove obsolete canonical permissions'; END IF;

  IF (SELECT count(*) FROM public."RolePermission" permission
      JOIN public."Role" role ON role.id = permission."roleId"
      WHERE role."organizationId" IS NULL AND role.slug = 'property-owner') <> 17
    OR NOT EXISTS (
      SELECT 1 FROM public."RolePermission" permission
      JOIN public."Role" role ON role.id = permission."roleId"
      WHERE role."organizationId" IS NULL AND role.slug = 'property-owner'
        AND permission.permission = 'offers:create'
    ) THEN RAISE EXCEPTION 'Seed must restore the exact current property-owner permission set'; END IF;

  IF (SELECT count(*) FROM public."Role" WHERE "organizationId" IS NULL AND "isSystem") <> 13
    OR EXISTS (
      SELECT 1 FROM public."Role" WHERE "organizationId" IS NULL AND "isSystem"
        AND (description IS NULL OR description = '')
    ) THEN RAISE EXCEPTION 'All 13 canonical roles must retain descriptions'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public."Role" role JOIN public."RolePermission" permission ON permission."roleId" = role.id
    WHERE role.id = 'seed-regression-custom-org' AND role."organizationId" = 'seed-regression-org'
      AND role.name = 'Custom owner label' AND role.description = 'Custom organization role'
      AND NOT role."isSystem" AND permission.permission = 'reports:read'
  ) OR NOT EXISTS (
    SELECT 1 FROM public."Role" role JOIN public."RolePermission" permission ON permission."roleId" = role.id
    WHERE role.id = 'seed-regression-custom-global' AND role."organizationId" IS NULL
      AND role.name = 'Custom global label' AND role.description = 'Outside the canonical set'
      AND NOT role."isSystem" AND permission.permission = 'documents:read'
  ) THEN RAISE EXCEPTION 'Seed must preserve organization-specific and unrelated custom roles'; END IF;
END;
$assert_seed_repair$;

CREATE TEMP TABLE _seed_roles_after_first ON COMMIT DROP AS
SELECT id, "organizationId", name, slug, description, "isSystem", "createdAt" FROM public."Role";
CREATE TEMP TABLE _seed_permissions_after_first ON COMMIT DROP AS
SELECT id, "roleId", permission FROM public."RolePermission";

\ir ../seed.sql

DO $assert_seed_replay$
BEGIN
  IF EXISTS (
    (SELECT * FROM _seed_roles_after_first EXCEPT
     SELECT id, "organizationId", name, slug, description, "isSystem", "createdAt" FROM public."Role")
    UNION ALL
    (SELECT id, "organizationId", name, slug, description, "isSystem", "createdAt" FROM public."Role"
     EXCEPT SELECT * FROM _seed_roles_after_first)
  ) OR EXISTS (
    (SELECT * FROM _seed_permissions_after_first EXCEPT SELECT id, "roleId", permission FROM public."RolePermission")
    UNION ALL
    (SELECT id, "roleId", permission FROM public."RolePermission" EXCEPT SELECT * FROM _seed_permissions_after_first)
  ) THEN RAISE EXCEPTION 'Repeated seed must preserve role and permission identities without duplicates'; END IF;
END;
$assert_seed_replay$;

ROLLBACK;
