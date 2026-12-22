import { parseStockholmDateTime } from "@/lib/stockholm-time";

export const AUDIT_ENTITY_LABELS: Record<string, string> = {
  property: "Fastighet", unit: "Objekt", listing: "Annons", unit_media: "Annonsbild",
  person: "Person", application: "Ansökan", offer: "Erbjudande", contract: "Avtal",
  contract_version: "Avtalsversion", signing_session: "Signering", termination: "Uppsägning",
  maintenance_request: "Felanmälan", work_order: "Arbetsorder", note: "Intern anteckning",
  invoice: "Faktura", payment: "Betalning", supplier: "Entreprenör", user: "Användare",
  staff_message: "Meddelande till hyresgäster", role: "Roll", api_key: "API-nyckel", integration_connection: "Integration",
  integration_sync_job: "Synkronisering", sync_review_item: "Granskningspost",
  webhook_subscription: "Webhook-prenumeration", webhook_delivery: "Webhook-leverans",
};

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  create: "Skapad", update: "Uppdaterad", delete: "Borttagen", status_change: "Status ändrad",
  read_protected: "Skyddad uppgift läst", export: "Export", integration_sync: "Synkronisering",
  webhook_redelivery: "Ny webhook-leverans begärd", password_reset_requested: "Nytt lösenord begärt",
  staff_message_sent: "Information skickad till fastigheten", staff_activation_resent: "Aktiveringslänk skickad igen",
};

const FIELD_LABELS: Record<string, string> = {
  uppgift: "Uppgift", status: "Status", title: "Rubrik", name: "Namn", firstName: "Förnamn", lastName: "Efternamn",
  email: "E-postadress", phone: "Telefonnummer", description: "Beskrivning", body: "Meddelande", subject: "Ämne",
  address: "Adress", postalCode: "Postnummer", city: "Ort", rent: "Hyra", price: "Pris", amount: "Belopp", currency: "Valuta",
  dueDate: "Förfallodatum", paidAt: "Betald", startDate: "Startdatum", endDate: "Slutdatum", effectiveEndDate: "Bekräftat slutdatum",
  createdAt: "Skapad", updatedAt: "Uppdaterad", publishedAt: "Publicerad", availableFrom: "Tillgänglig från",
  scheduledAt: "Bokad tid", completedAt: "Slutförd", recipientCount: "Antal mottagare", purpose: "Ändamål", isImportant: "Viktigt driftsmeddelande",
  propertyId: "Fastighetens ID", unitId: "Objektets ID", contractId: "Avtalets ID", personId: "Personens ID", userId: "Användarens ID",
  listingId: "Annonsens ID", applicationId: "Ansökans ID", supplierId: "Entreprenörens ID", versionId: "Avtalsversionens ID",
  version: "Version", versionNumber: "Versionsnummer", reason: "Orsak", comment: "Kommentar", priority: "Prioritet", category: "Kategori",
  isActive: "Aktiv", publiclyListed: "Visas offentligt", protectedIdentity: "Skyddade personuppgifter", role: "Roll", roles: "Roller",
  permission: "Behörighet", permissions: "Behörigheter", scopes: "API-behörigheter", allowedIps: "Tillåtna IP-adresser",
  noticePeriodMonths: "Uppsägningstid i månader", monthlyIncome: "Månadsinkomst", employment: "Sysselsättning", type: "Typ",
  timeSpent: "Rapporterad tid", materialCost: "Materialkostnad", laborCost: "Arbetskostnad", report: "Arbetsrapport", reportNotes: "Rapportanteckningar",
  expiresAt: "Gäller till", signedAt: "Signerad", landlordCountersignedAt: "Hyresvärdens kontrasignering", requiredSignature: "Signatur krävs",
  retained: "Bevarad", deleted: "Borttagen", sent: "Skickad", readAt: "Läst", optionalNotificationsEnabled: "Valfria informationsmeddelanden",
};

export function auditFieldLabel(key: string): string {
  return FIELD_LABELS[key] ?? key.replace(/([a-zåäö])([A-ZÅÄÖ])/g, "$1 $2").replaceAll("_", " ");
}

/** Keep nested changes readable without a raw JSON blob as the primary presentation. */
export function readableAuditValue(value: unknown, depth = 0): string {
  if (value === null || value === undefined) return "–";
  if (typeof value === "boolean") return value ? "Ja" : "Nej";
  if (typeof value === "number") return value.toLocaleString("sv-SE");
  if (Array.isArray(value)) return value.length ? value.map(item => readableAuditValue(item, depth + 1)).join("\n") : "Ingen";
  if (typeof value === "object") {
    if (depth > 5) return "Underliggande uppgifter ändrade";
    return Object.entries(value).map(([key, item]) => `${auditFieldLabel(key)}: ${readableAuditValue(item, depth + 1)}`).join("\n") || "Ingen";
  }
  return String(value);
}

export type AuditFilters = { entity: string; action: string; actor: string; record: string; from: string; to: string };
type Params = Record<string, string | string[] | undefined>;
const scalar = (value: string | string[] | undefined) => typeof value === "string" ? value.trim().slice(0, 128) : "";
const date = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
};

export function parseAuditFilters(params: Params): { filters: AuditFilters; error?: string } {
  const from = scalar(params.fran), to = scalar(params.till);
  const filters: AuditFilters = {
    entity: scalar(params.entity), action: scalar(params.action),
    actor: ["user", "system", "api_key"].includes(scalar(params.actor)) ? scalar(params.actor) : "",
    record: scalar(params.post), from, to,
  };
  if ((from && !date(from)) || (to && !date(to))) return { filters, error: "Ange giltiga kalenderdatum." };
  if (from && to && from > to) return { filters, error: "Från-datum måste vara samma dag som eller före till-datum." };
  return { filters };
}

export function auditFilterQuery(filters: AuditFilters): Record<string, string> {
  return Object.fromEntries(Object.entries({ entity: filters.entity, action: filters.action, actor: filters.actor, post: filters.record, fran: filters.from, till: filters.to }).filter(([, value]) => value));
}

export function auditDateBoundary(value: string, inclusiveEnd = false): string | undefined {
  if (!value || !date(value)) return;
  const day = inclusiveEnd ? new Date(Date.parse(`${value}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10) : value;
  return parseStockholmDateTime(`${day}T00:00`)?.toISOString();
}
