-- Safe baseline data. No demo users or passwords are created.
-- Migrations may already have created the canonical organization with another id.
INSERT INTO "Organization" ("id","name","legalName","orgNumber","email","dataProtectionEmail","updatedAt")
VALUES ('11111111-1111-4111-8111-111111111111','Östgöta El Teknik','Östgöta El Teknik AB',
        '559350-5620','info@faddebo.se','info@faddebo.se',now())
ON CONFLICT ("orgNumber") DO UPDATE SET
  "name"=EXCLUDED."name", "legalName"=EXCLUDED."legalName",
  "email"=EXCLUDED."email", "dataProtectionEmail"=EXCLUDED."dataProtectionEmail", "updatedAt"=now();

INSERT INTO "Brand" ("id","organizationId","name","slug","legalDisplayName","supportEmail",
  "privacyPolicyUrl","termsUrl","isPrimary","status","updatedAt")
SELECT COALESCE((SELECT b.id FROM "Brand" b WHERE b."organizationId"=o.id AND b.slug='faddebo'),
                CASE WHEN EXISTS (SELECT 1 FROM "Brand" WHERE id='22222222-2222-4222-8222-222222222222')
                  THEN gen_random_uuid()::text ELSE '22222222-2222-4222-8222-222222222222' END),
  o.id,'FaddeBo','faddebo',
  'FaddeBo – ett varumärke inom Östgöta El Teknik AB, org.nr 559350-5620',
  'info@faddebo.se','/integritetspolicy','/allmanna-villkor',true,'ACTIVE',now()
FROM "Organization" o WHERE o."orgNumber"='559350-5620'
ON CONFLICT ("organizationId","slug") DO UPDATE SET
  "name"=EXCLUDED."name","legalDisplayName"=EXCLUDED."legalDisplayName",
  "supportEmail"=EXCLUDED."supportEmail","privacyPolicyUrl"=EXCLUDED."privacyPolicyUrl",
  "termsUrl"=EXCLUDED."termsUrl","isPrimary"=true,"status"='ACTIVE',"updatedAt"=now();

-- Canonical system-role data follows src/lib/permissions.ts. The parity test
-- prevents a reseed from reverting metadata or later operational grants.
-- Existing role ids and organization-specific/custom roles are preserved.
DO $seed_system_roles$
DECLARE
  definition record;
  canonical_role_id text;
BEGIN
  FOR definition IN
    SELECT * FROM jsonb_to_recordset($system_roles$
[
  {
    "slug": "superadmin",
    "name": "Ägare / superadmin",
    "description": "Full ägarbehörighet i hela FaddeBo, inklusive personal och roller.",
    "permissions": [
      "*"
    ]
  },
  {
    "slug": "org-admin",
    "name": "Bolagsadmin",
    "description": "Administrerar bolagets användare och samtliga verksamhetsflöden.",
    "permissions": [
      "persons:*",
      "users:*",
      "roles:*",
      "properties:*",
      "buildings:*",
      "units:*",
      "listings:*",
      "applications:*",
      "viewings:*",
      "offers:*",
      "contracts:*",
      "terminations:*",
      "inspections:*",
      "invoices:*",
      "payments:*",
      "maintenance:*",
      "workorders:*",
      "suppliers:*",
      "documents:*",
      "messages:*",
      "notifications:*",
      "integrations:*",
      "webhooks:*",
      "apikeys:*",
      "imports:*",
      "reports:*",
      "audit:read",
      "settings:*"
    ]
  },
  {
    "slug": "property-owner",
    "name": "Fastighetsägare",
    "description": "Hanterar annonser, ansökningar och erbjudanden samt läser förvaltningsunderlag.",
    "permissions": [
      "properties:read",
      "buildings:read",
      "units:read",
      "listings:read",
      "listings:create",
      "listings:update",
      "listings:delete",
      "applications:read",
      "applications:update",
      "offers:create",
      "contracts:read",
      "invoices:read",
      "payments:read",
      "reports:*",
      "maintenance:read",
      "workorders:read",
      "audit:read"
    ]
  },
  {
    "slug": "property-manager",
    "name": "Fastighetsvärd / förvaltare",
    "description": "Operativ helhetsbehörighet för uthyrning, hyresgäster och förvaltning.",
    "permissions": [
      "persons:*",
      "properties:*",
      "buildings:*",
      "units:*",
      "listings:*",
      "applications:*",
      "viewings:*",
      "offers:*",
      "contracts:*",
      "terminations:*",
      "inspections:*",
      "maintenance:*",
      "workorders:*",
      "suppliers:*",
      "documents:*",
      "messages:*",
      "invoices:read",
      "payments:read",
      "imports:*",
      "reports:read"
    ]
  },
  {
    "slug": "caretaker",
    "name": "Kvartersvärd",
    "description": "Boendeservice, felanmälningar och arbetsorder.",
    "permissions": [
      "properties:read",
      "buildings:read",
      "units:read",
      "maintenance:*",
      "workorders:*",
      "messages:*",
      "persons:read",
      "documents:read"
    ]
  },
  {
    "slug": "leasing-agent",
    "name": "Uthyrare",
    "description": "Annonser, ansökningar, visningar, erbjudanden och avtal.",
    "permissions": [
      "persons:*",
      "units:read",
      "units:update",
      "listings:*",
      "applications:*",
      "viewings:*",
      "offers:*",
      "contracts:*",
      "documents:*",
      "messages:*",
      "reports:read"
    ]
  },
  {
    "slug": "sales-manager",
    "name": "Försäljningsansvarig",
    "description": "Försäljning, kommersiella objekt och visningar. Uthyrare hanterar hyreserbjudanden.",
    "permissions": [
      "persons:read",
      "units:read",
      "units:update",
      "listings:*",
      "viewings:*",
      "contracts:*",
      "documents:*",
      "messages:*",
      "reports:read"
    ]
  },
  {
    "slug": "finance",
    "name": "Ekonom",
    "description": "Fakturor, betalningar, integrationer och ekonomirapporter.",
    "permissions": [
      "persons:read",
      "contracts:read",
      "invoices:*",
      "payments:*",
      "integrations:*",
      "reports:*",
      "audit:read"
    ]
  },
  {
    "slug": "customer-service",
    "name": "Kundtjänst",
    "description": "Kundservice, ärenden, meddelanden och relevanta läsvyer.",
    "permissions": [
      "persons:read",
      "persons:update",
      "units:read",
      "listings:read",
      "applications:read",
      "applications:update",
      "contracts:read",
      "invoices:read",
      "maintenance:*",
      "messages:*",
      "documents:read"
    ]
  },
  {
    "slug": "facility-worker",
    "name": "Fastighetsskötare",
    "description": "Utför och uppdaterar felanmälningar och arbetsorder.",
    "permissions": [
      "maintenance:read",
      "maintenance:update",
      "workorders:read",
      "workorders:update",
      "units:read"
    ]
  },
  {
    "slug": "inspector",
    "name": "Besiktningsman",
    "description": "Besiktningar och tillhörande dokument.",
    "permissions": [
      "inspections:*",
      "units:read",
      "contracts:read",
      "documents:create",
      "documents:read"
    ]
  },
  {
    "slug": "contractor",
    "name": "Entreprenör",
    "description": "Ser och uppdaterar endast leverantörens egna arbetsorder.",
    "permissions": [
      "workorders:read",
      "workorders:update"
    ]
  },
  {
    "slug": "report-viewer",
    "name": "Rapportläsare",
    "description": "Läsbehörighet till rapporter.",
    "permissions": [
      "reports:read"
    ]
  }
]
$system_roles$::jsonb) AS data(slug text, name text, description text, permissions text[])
  LOOP
    INSERT INTO public."Role" ("id", "organizationId", "name", "slug", "description", "isSystem", "updatedAt")
    VALUES (gen_random_uuid()::text, NULL, definition.name, definition.slug, definition.description, true, now())
    ON CONFLICT ("slug") WHERE "organizationId" IS NULL
    DO UPDATE SET "name" = EXCLUDED."name", "description" = EXCLUDED."description",
      "isSystem" = true, "updatedAt" = now()
    RETURNING "id" INTO canonical_role_id;

    DELETE FROM public."RolePermission" permission
    WHERE permission."roleId" = canonical_role_id
      AND NOT (permission."permission" = ANY(definition.permissions));

    INSERT INTO public."RolePermission" ("id", "roleId", "permission")
    SELECT gen_random_uuid()::text, canonical_role_id, permission
    FROM unnest(definition.permissions) AS permission
    ON CONFLICT ("roleId", "permission") DO NOTHING;
  END LOOP;
END;
$seed_system_roles$;
