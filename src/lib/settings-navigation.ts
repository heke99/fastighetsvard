import { hasPermission, type Resource } from "@/lib/permissions";

export const RESOURCE_LABELS: Record<Resource, string> = {
  organizations: "Organisation", persons: "Personer", users: "Användare", roles: "Roller", properties: "Fastigheter", buildings: "Byggnader",
  units: "Objekt", listings: "Annonser", applications: "Ansökningar", viewings: "Visningar", offers: "Erbjudanden", contracts: "Avtal",
  terminations: "Uppsägningar", inspections: "Besiktningar", invoices: "Fakturor", payments: "Betalningar", maintenance: "Felanmälningar",
  workorders: "Arbetsorder", suppliers: "Entreprenörer", documents: "Dokument", messages: "Meddelanden", notifications: "Aviseringar",
  integrations: "Integrationer", webhooks: "Webhooks", apikeys: "API-nycklar", imports: "Import", reports: "Rapporter", audit: "Revisionslogg", settings: "Inställningar",
};
export const ACTION_LABELS = { read: "Läsa", create: "Skapa", update: "Ändra", delete: "Ta bort", approve: "Godkänna", export: "Exportera" } as const;

export function permissionLabel(permission: string) {
  if (permission === "*") return "Fullständig åtkomst till alla funktioner";
  const [resource, action] = permission.split(":");
  const resourceLabel = RESOURCE_LABELS[resource as Resource] ?? resource;
  return action === "*" ? `${resourceLabel}: alla åtgärder` : `${resourceLabel}: ${ACTION_LABELS[action as keyof typeof ACTION_LABELS] ?? action}`;
}

export function apiScopeLabel(scope: string) {
  if (scope === "*") return "Fullständig API-åtkomst";
  const [resource, action] = scope.split(":");
  const aliases: Record<string, string> = { customers: "Kunder", tenants: "Hyresgäster", "credit-notes": "Kreditnotor", "webhook-subscriptions": "Webhook-prenumerationer" };
  return `${RESOURCE_LABELS[resource as Resource] ?? aliases[resource] ?? resource}: ${action === "read" ? "läsa" : action === "write" ? "skriva" : action === "*" ? "alla åtgärder" : action}`;
}

const settingsLinks: { resource: Resource; href: string; title: string; description: string }[] = [
  { resource: "users", href: "/admin/anvandare", title: "Användare och åtkomst", description: "Bjud in personal, se roller och hantera kontons åtkomst." },
  { resource: "users", href: "/admin/anvandare?vy=roller", title: "Rollkatalog", description: "Se vad varje roll ansvarar för och vilka behörigheter den har." },
  { resource: "suppliers", href: "/admin/entreprenorer", title: "Entreprenörer", description: "Kontaktuppgifter och tillgång till entreprenörsportalen." },
  { resource: "integrations", href: "/admin/integrationer", title: "Integrationer och synk", description: "Följ synkronisering och granska uppgifter från externa system." },
  { resource: "apikeys", href: "/admin/api-nycklar", title: "API-nycklar", description: "Skapa och spärra integrationsnycklar med valda behörigheter." },
  { resource: "webhooks", href: "/admin/webhooks", title: "Webhooks", description: "Hantera händelseprenumerationer och följ leveransförsök." },
  { resource: "audit", href: "/admin/revisionslogg", title: "Revisionslogg", description: "Följ vem som har gjort ändringar och när de gjordes." },
];

export function settingsNavigation(permissions: string[]) {
  return settingsLinks.filter(link => hasPermission(permissions, link.resource, "read"));
}
