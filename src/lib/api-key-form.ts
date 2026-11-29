import { ipv4, ipv6, union } from "zod/mini";
import { API_SCOPES } from "@/lib/permissions";
import { apiScopeLabel } from "@/lib/settings-navigation";

const address = union([ipv4(), ipv6()]);

export function apiKeyIpError(value: string): string | undefined {
  if (!value.trim()) return undefined;
  return address.safeParse(value.trim()).success ? undefined : "Ange en giltig IPv4- eller IPv6-adress utan port eller nätmask.";
}

export const API_SCOPE_GROUPS = [...new Set(API_SCOPES.map(scope => scope.split(":")[0]))].map(resource => ({
  resource,
  label: apiScopeLabel(`${resource}:read`).replace(/: läsa$/, ""),
  scopes: API_SCOPES.filter(scope => scope.startsWith(`${resource}:`)),
}));
