import "server-only";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

type Row = Record<string, any>;

function fail(operation: string, error: { code?: string } | null): never {
  throw new Error(`${operation} misslyckades (${error?.code ?? "database_error"}).`);
}

function verifiedCatalogReceipt(value: unknown): Row {
  if (!value || typeof value !== "object" || !("id" in value) || typeof value.id !== "string" || !value.id.trim()) {
    throw new Error("Skapandet kunde inte bekräftas. Kontrollera listan innan du försöker igen.");
  }
  return value as Row;
}

function createAuditedCatalogRecord(
  entity: "unit" | "listing",
  input: { organizationId: string; actorUserId: string; values: Row },
) {
  return createAdminClient().rpc("create_audited_admin_catalog_record", {
    p_organization_id: input.organizationId,
    p_actor_user_id: input.actorUserId,
    p_entity: entity,
    p_values: input.values,
  });
}

export async function createPropertyRecord(input: {
  organizationId: string;
  actorUserId: string;
  operationId: string;
  values: Row;
}) {
  const { data, error } = await createAdminClient().rpc("create_admin_property_once", {
    p_organization_id: input.organizationId,
    p_actor_user_id: input.actorUserId,
    p_operation_id: input.operationId,
    p_values: { ...input.values, publiclyListed: input.values.publiclyListed === true },
  });
  if (error?.message === "idempotency_key_reused_with_different_request") {
    throw new Error("Försöket hör till andra uppgifter. Försök igen med uppgifterna från första försöket eller kontrollera fastighetslistan innan du börjar om.");
  }
  if (error) fail("Skapa fastighet", error);
  return verifiedCatalogReceipt(data);
}

export async function createUnitRecord(input: {
  organizationId: string;
  actorUserId: string;
  propertyId: string;
  unitNumber: string;
  values: Row;
}) {
  const admin = createAdminClient();
  const { data: property, error: propertyError } = await admin
    .from("Property")
    .select("id")
    .eq("organizationId", input.organizationId)
    .eq("id", input.propertyId)
    .maybeSingle();
  if (propertyError) fail("Verifiera fastighet", propertyError);
  if (!property) return { status: "property_not_found" as const };
  const { data: existing, error: existingError } = await admin
    .from("Unit")
    .select("id")
    .eq("organizationId", input.organizationId)
    .eq("propertyId", input.propertyId)
    .eq("unitNumber", input.unitNumber)
    .maybeSingle();
  if (existingError) fail("Verifiera objektsnummer", existingError);
  if (existing) return { status: "unit_exists" as const };
  const { data, error } = await createAuditedCatalogRecord("unit", {
    ...input,
    values: { ...input.values, propertyId: input.propertyId, unitNumber: input.unitNumber },
  });
  if (error) {
    if (error.code === "23505") return { status: "unit_exists" as const };
    fail("Skapa objekt", error);
  }
  return { status: "created" as const, unit: verifiedCatalogReceipt(data) };
}

export async function createListingRecord(input: {
  organizationId: string;
  actorUserId: string;
  operationId: string;
  unitId: string;
  baseSlug: string;
  values: Row;
}) {
  const admin = createAdminClient();
  const { data: unit, error: unitError } = await admin
    .from("Unit")
    .select("id,unitNumber,rent,price,availableFrom")
    .eq("organizationId", input.organizationId)
    .eq("id", input.unitId)
    .maybeSingle();
  if (unitError) fail("Verifiera annonsobjekt", unitError);
  if (!unit) return { status: "unit_not_found" as const };
  const unitSlug = String(unit.unitNumber)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const rootSlug = [input.baseSlug, unitSlug].filter(Boolean).join("-");
  for (let suffix = 0; suffix < 100; suffix += 1) {
    const slug = suffix === 0 ? rootSlug : `${rootSlug}-${suffix + 1}`;
    const { data, error } = await admin.rpc("create_admin_listing_once", {
      p_organization_id: input.organizationId,
      p_actor_user_id: input.actorUserId,
      p_operation_id: input.operationId,
      p_unit_id: input.unitId,
      p_slug: slug,
      p_values: input.values,
    });
    if (!error) {
      return {
        status: "created" as const,
        listing: verifiedCatalogReceipt(data),
        unit: unit as unknown as Row,
      };
    }
    if (error.message?.includes("idempotency_key_reused_with_different_request")) {
      throw new Error("Det tidigare skapandeförsöket hade andra uppgifter. Öppna annonslistan och kontrollera utkastet innan du gör ett nytt försök.");
    }
    if (error.code === "23514" && error.message === "listing_category_not_public") {
      return { status: "unit_not_publishable" as const };
    }
    if (error.code !== "23505") fail("Skapa annons", error);
  }
  throw new Error("Kunde inte skapa en unik annonsadress.");
}

export async function canProvisionSupplierPortal(organizationId: string, supplierId: string) {
  const admin = createAdminClient();
  const [supplier, linkedUser] = await Promise.all([
    admin.from("Supplier").select("id").eq("organizationId", organizationId)
      .eq("id", supplierId).eq("isActive", true).maybeSingle(),
    admin.from("User").select("id").eq("organizationId", organizationId)
      .eq("supplierId", supplierId).limit(1).maybeSingle(),
  ]);
  if (supplier.error || linkedUser.error) throw new Error("Entreprenörens konto kunde inte kontrolleras.");
  return Boolean(supplier.data && !linkedUser.data);
}

export async function provisionExistingSupplierPortal(input: {
  organizationId: string;
  actorUserId: string;
  supplierId: string;
  authUserId: string;
  email: string;
}) {
  const { error } = await createAdminClient().rpc("provision_existing_supplier_portal", {
    p_organization_id: input.organizationId,
    p_actor_user_id: input.actorUserId,
    p_supplier_id: input.supplierId,
    p_auth_user_id: input.authUserId,
    p_email: input.email,
  });
  if (error) {
    throw new Error(error.message.includes("supplier_portal_already_exists")
      ? "Entreprenören har redan ett portalkonto."
      : "Entreprenörens portalkonto kunde inte skapas.");
  }
}

export async function provisionSupplier(input: {
  organizationId: string;
  actorUserId: string;
  name: string;
  orgNumber?: string;
  email?: string;
  phone?: string;
  specialty?: string;
  authUserId?: string;
  contractorEmail?: string;
}) {
  const { data, error } = await createAdminClient().rpc("provision_supplier", {
    p_organization_id: input.organizationId,
    p_actor_user_id: input.actorUserId,
    p_name: input.name,
    p_org_number: input.orgNumber ?? null,
    p_email: input.email ?? null,
    p_phone: input.phone ?? null,
    p_specialty: input.specialty ?? null,
    p_auth_user_id: input.authUserId ?? null,
    p_contractor_email: input.contractorEmail ?? null,
  });
  if (error) fail("Provisionera entreprenör", error);
  return data as { supplierId: string; userId?: string };
}

export async function createIntegrationConnectionRecord(input: {
  organizationId: string;
  provider: string;
  name: string;
  credentialsEncrypted: string | null;
  webhookSecret: string;
}) {
  const { data, error } = await createAdminClient()
    .from("IntegrationConnection")
    .insert({ id: randomUUID(), ...input })
    .select("id,provider,name,webhookSecret")
    .single();
  if (error) fail("Skapa integration", error);
  return data as unknown as Row;
}

export async function toggleWebhookSubscription(organizationId: string, subscriptionId: string, desiredActive: boolean) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("WebhookSubscription")
    .update({
      isActive: desiredActive,
      disabledAt: desiredActive ? null : new Date().toISOString(),
      disabledReason: desiredActive ? null : "Avstängd manuellt",
      consecutiveFailures: 0,
    })
    .eq("organizationId", organizationId)
    .eq("id", subscriptionId)
    .is("retiredAt", null)
    .neq("isActive", desiredActive)
    .select("id").maybeSingle();
  if (error) fail("Växla webhook-prenumeration", error);
  return Boolean(data);
}

export async function webhookSubscriptionState(organizationId: string, subscriptionId: string) {
  const { data, error } = await createAdminClient().from("WebhookSubscription")
    .select("id,isActive,retiredAt").eq("organizationId", organizationId).eq("id", subscriptionId).maybeSingle();
  if (error) fail("Kontrollera webhook-prenumeration", error);
  return data;
}

export async function createApiKeyRecord(input: {
  organizationId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  scopes: string[];
  allowedIps: string[];
}) {
  const { data, error } = await createAdminClient()
    .from("ApiKey")
    .insert({ id: randomUUID(), ...input })
    .select("id,name,scopes")
    .single();
  if (error) fail("Skapa API-nyckel", error);
  return data as unknown as Row;
}

export async function revokeApiKeyRecord(organizationId: string, apiKeyId: string) {
  const { data, error } = await createAdminClient()
    .from("ApiKey")
    .update({ isActive: false, revokedAt: new Date().toISOString() })
    .eq("organizationId", organizationId)
    .eq("id", apiKeyId)
    .select("id")
    .maybeSingle();
  if (error) fail("Revokera API-nyckel", error);
  return data as unknown as Row | null;
}

export async function createCustomRole(input: {
  organizationId: string;
  actorUserId: string;
  name: string;
  slug: string;
  description: string;
  permissions: string[];
}) {
  const { data, error } = await createAdminClient().rpc("create_custom_role", {
    p_organization_id: input.organizationId,
    p_actor_user_id: input.actorUserId,
    p_name: input.name,
    p_slug: input.slug,
    p_description: input.description,
    p_permissions: input.permissions,
  });
  if (error) {
    if (error.message.includes("role_slug_exists")) return null;
    if (error.message.includes("reserved_role_slug")) throw new Error("Namnet är reserverat för en systemroll.");
    if (error.message.includes("role_actor_forbidden")) {
      throw new Error("Du saknar behörighet att skapa roller.");
    }
    if (error.message.includes("privileged_role_assignment_denied")) {
      throw new Error("Endast ägarkontot kan skapa en roll med fullständig åtkomst.");
    }
    if (error.message.includes("invalid_permission")) {
      throw new Error("Rollen innehåller en ogiltig behörighet.");
    }
    fail("Skapa roll", error);
  }
  return data as { roleId: string };
}
