import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CurrentUser } from "@/lib/auth";

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === "string");
}

const invalidContext = "Användarkontextens format är ogiltigt.";

export async function readCurrentUserContext(
  client: SupabaseClient
): Promise<CurrentUser | null> {
  const { data, error } = await client.rpc("current_user_context");
  if (error) throw new Error(`Användarkontext kunde inte läsas (${error.code}).`);
  if (data === null) return null;
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error(invalidContext);
  const value = data as Record<string, unknown>;
  const scopedPermissions = value.propertyPermissions ?? [];
  if (typeof value.id !== "string" || !value.id || typeof value.email !== "string" ||
      !isStringArray(value.permissions) || !isStringArray(value.roleSlugs) || !Array.isArray(scopedPermissions)) {
    throw new Error(invalidContext);
  }
  const person =
    value.person && typeof value.person === "object" && !Array.isArray(value.person)
      ? value.person as Record<string, unknown>
      : null;
  const propertyPermissions = scopedPermissions.map((scope: unknown) => {
    if (!scope || typeof scope !== "object" || !("propertyId" in scope) || !("permissions" in scope) ||
        typeof scope.propertyId !== "string" || !isStringArray(scope.permissions)) throw new Error(invalidContext);
    return { propertyId: scope.propertyId, permissions: scope.permissions };
  });
  return {
    id: value.id,
    email: value.email,
    organizationId: value.organizationId ? String(value.organizationId) : null,
    personId: value.personId ? String(value.personId) : null,
    supplierId: value.supplierId ? String(value.supplierId) : null,
    permissions: value.permissions,
    propertyPermissions,
    roleSlugs: value.roleSlugs,
    roleNames: Array.isArray(value.roleNames) ? value.roleNames.map(String) : [],
    person: person
      ? {
          id: String(person.id),
          firstName: String(person.firstName),
          lastName: String(person.lastName),
          roles: Array.isArray(person.roles) ? person.roles.map(String) : [],
        }
      : null,
  };
}

export async function recordCurrentLogin(client: SupabaseClient, ip?: string) {
  const { error } = await client.rpc("record_current_login", {
    p_ip: ip ?? null,
  });
  if (error) throw new Error(`Inloggningen kunde inte registreras (${error.code}).`);
}
