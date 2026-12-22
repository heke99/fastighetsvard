import { hasOperationalPermission, type PropertyPermissionScope } from "./permissions";

/** Quote a PostgREST ilike operand; punctuation in user input is always data. */
export function adminSearchPattern(input: string) {
  const escaped = input.trim().slice(0, 120).replace(/[\\%_]/g, character => `\\${character}`);
  return `"%${escaped.replace(/"/g, '\\"')}%"`;
}

export const adminSearchKinds = {
  properties: "Fastigheter",
  units: "Objekt",
  listings: "Annonser",
  persons: "Personer",
  contracts: "Avtal",
  invoices: "Fakturor",
  maintenance: "Felanmälningar",
  workorders: "Arbetsorder",
} as const;

export type AdminSearchKind = keyof typeof adminSearchKinds;

export function parseAdminSearchKind(value: unknown): AdminSearchKind | undefined {
  return typeof value === "string" && Object.hasOwn(adminSearchKinds, value)
    ? value as AdminSearchKind : undefined;
}

export function searchableKinds(user: {permissions: string[]; propertyPermissions?: PropertyPermissionScope[]}) {
  return (Object.keys(adminSearchKinds) as AdminSearchKind[]).filter(kind =>
    hasOperationalPermission(user, kind, "read"));
}
