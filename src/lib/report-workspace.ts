import { rentalOccupancyRate } from "@/lib/rental-occupancy";
import { applicationStatusOptions, invoiceStatusText } from "@/components/StatusBadges";
import { maintenanceStatusLabels } from "@/lib/status-labels";
import type { UnitType, UnitStatus } from "@/lib/database-types";

export const REPORT_UNIT_TYPES: Record<UnitType, string> = { APARTMENT: "Hyreslägenhet", APARTMENT_SALE: "Bostadsrätt", COMMERCIAL: "Lokal", OFFICE: "Kontor", RETAIL: "Butik", WAREHOUSE: "Lager", GARAGE: "Garage", PARKING: "Parkering", STORAGE: "Förråd", STUDENT: "Studentbostad", SHORT_TERM: "Korttidsboende", LAND: "Mark", PROPERTY_SALE: "Fastighet till salu" };
const unitStatuses: Record<UnitStatus, string> = { DRAFT: "Utkast", NOT_PUBLISHED: "Ej publicerad", UPCOMING: "Kommande", PUBLISHED: "Publicerad", APPLICATION_OPEN: "Ansökan öppen", VIEWING: "Visning", OFFER_SENT: "Erbjudande skickat", RESERVED: "Reserverad", CONTRACT_SENT: "Avtal skickat", RENTED: "Uthyrd", FOR_SALE: "Till salu", BIDDING: "Budgivning", SOLD: "Såld", RENOVATING: "Renoveras", BLOCKED: "Spärrad", NOT_RENTABLE: "Ej uthyrningsbar", ARCHIVED: "Arkiverad" };
export const REPORT_METRICS = { units: "Objekt", occupancy: "Avtalsbeläggning", applications: "Ansökningar", maintenance: "Felanmälningar", work_orders: "Arbetsorder", move_ins: "Slutförda inflyttningar", terminations: "Registrerade uppsägningar", listings: "Annonser", invoices: "Fakturor och krediter" } as const;
export type ReportMetric = keyof typeof REPORT_METRICS;
export const isSnapshotMetric = (metric?: ReportMetric) => metric === "units" || metric === "occupancy";
export type ReportPeriod = "current" | "previous" | "snapshot";
export type ReportFilters = { from: string; to: string; propertyId: string; unitType: string; metric?: ReportMetric; status: string; currency: string; period: ReportPeriod; page: number; compare: boolean };
export type ReportGroup = { period: ReportPeriod; kind: ReportMetric; status: string; currency: string | null; count: number; amount: number; paid: number; ordinary_count: number; overdue_count: number; overdue_balance: number };
export type ReportRow = { kind: ReportMetric; id: string; number: string; status: string; day: string | null; unit_id: string | null; property_id: string | null; property_name: string | null; unit_number: string | null; unit_type: string | null; amount: number; paid: number; currency: string | null; credit: boolean; overdue: boolean; overdue_balance: number; contract_id: string | null; period: ReportPeriod };
export type ReportSnapshot = { detailRevision?: string; from: string; to: string; previousFrom: string; previousTo: string; days: number; asOf: string; occupancyReferenceDay: string; property: { id: string; name: string } | null; groups: ReportGroup[]; rows: ReportRow[]; total: number };
const single = (value: string | string[] | undefined) => typeof value === "string" ? value : "";
export const reportDay = (now = new Date()) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
export function shiftReportDay(day: string, days: number) { const date = new Date(`${day}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + days); return date.toISOString().slice(0, 10); }
const validDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T12:00:00Z`)) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;

export function parseReportFilters(params: Record<string, string | string[] | undefined>, now = new Date()) {
  const today = reportDay(now), errors: string[] = [];
  if (Object.values(params).some(Array.isArray)) errors.push("Välj ett värde per filter.");
  if (params.jamfor && !["ingen", "foregaende"].includes(single(params.jamfor))) errors.push("Jämförelsevalet är ogiltigt.");
  const from = single(params.fran) || shiftReportDay(today, -89), to = single(params.till) || today;
  if (!validDay(from) || !validDay(to)) errors.push("Ange giltiga datum för från och till.");
  else if (from > to) errors.push("Från-datum får inte vara senare än till-datum.");
  else if ((Date.parse(to) - Date.parse(from)) / 86400000 > 3660 || from < "1970-01-01" || to > "2200-12-31") errors.push("Välj ett datumintervall på högst tio år mellan 1970 och 2200.");
  const propertyId = single(params.fastighet), unitType = single(params.typ), metric = single(params.matt), status = single(params.status), currency = single(params.valuta);
  if (propertyId && !/^[a-zA-Z0-9_-]{1,128}$/.test(propertyId)) errors.push("Fastighetsvalet är ogiltigt.");
  if (unitType && !Object.hasOwn(REPORT_UNIT_TYPES, unitType)) errors.push("Objektstypen är ogiltig.");
  if (metric && !Object.hasOwn(REPORT_METRICS, metric)) errors.push("Rapportmåttet är ogiltigt.");
  if (status && !/^([A-Z_]{1,40}|ordinary|overdue)$/.test(status)) errors.push("Statusurvalet är ogiltigt.");
  if (currency && !/^[A-Z]{3}$/.test(currency)) errors.push("Valutan är ogiltig.");
  const rawPeriod = single(params.period) || "current";
  if (!["current", "previous", "snapshot"].includes(rawPeriod) || (rawPeriod === "snapshot" && metric && !isSnapshotMetric(metric as ReportMetric))) errors.push("Jämförelseperioden är ogiltig.");
  const page = /^\d+$/.test(single(params.sida)) ? Number(params.sida) : 1;
  if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000) errors.push("Sidan är ogiltig.");
  return { errors, filters: { from, to, propertyId, unitType, metric: metric ? metric as ReportMetric : undefined, status, currency, period: isSnapshotMetric(metric as ReportMetric) ? "snapshot" : rawPeriod as ReportPeriod, page, compare: params.jamfor !== "ingen" } satisfies ReportFilters };
}

export function reportQuery(filters: ReportFilters, changes: Partial<ReportFilters> = {}) {
  const f = { ...filters, ...changes };
  return { fran: f.from, till: f.to, ...(f.propertyId ? { fastighet: f.propertyId } : {}), ...(f.unitType ? { typ: f.unitType } : {}),
    jamfor: f.compare ? "foregaende" : "ingen", ...(f.metric ? { matt: f.metric, period: f.period } : {}), ...(f.status ? { status: f.status } : {}), ...(f.currency ? { valuta: f.currency } : {}) };
}
export const reportHref = (filters: ReportFilters, changes: Partial<ReportFilters> = {}) => `/admin/rapporter?${new URLSearchParams(reportQuery(filters, changes))}`;

export function reportStatusLabel(metric: ReportMetric, status: string) {
  if (status === "ordinary") return "Ordinarie fakturor";
  if (status === "overdue") return "Förfallna fakturor";
  if (metric === "occupancy") return ({ OCCUPIED: "Aktuellt aktivt avtal", AVAILABLE: "Tillgänglig utan aktuellt avtal", VACANT: "Övrigt utan aktuellt avtal" } as Record<string, string>)[status] ?? "Okänd status";
  if (metric === "units") return unitStatuses[status as UnitStatus] ?? "Okänd status";
  if (metric === "applications") return applicationStatusOptions.find(option => option.value === status)?.label ?? "Okänd status";
  if (metric === "maintenance") return maintenanceStatusLabels[status as keyof typeof maintenanceStatusLabels] ?? "Okänd status";
  if (metric === "invoices") { const label = invoiceStatusText(status); return label === status ? "Okänd status" : label; }
  const labels: Record<string, string> = { CREATED: "Skapad", OFFERED: "Erbjuden", ACCEPTED: "Accepterad", REJECTED: "Avvisad", BOOKED: "Bokad", IN_PROGRESS: "Pågående", DONE: "Utförd", APPROVED: "Godkänd", INVOICED: "Fakturerad", CANCELLED: "Avbruten", REQUESTED: "Begärd", CONFIRMED: "Bekräftad", INSPECTION_BOOKED: "Besiktning bokad", COMPLETED: "Slutförd", DRAFT: "Utkast", SCHEDULED: "Schemalagd", PUBLISHED: "Publicerad", PAUSED: "Pausad", UNPUBLISHED: "Avpublicerad" };
  return labels[status] ?? "Okänd status";
}

export type ReportMeasure = { key: string; section: string; label: string; metric: ReportMetric; status?: string; currency?: string; format: "number" | "money" | "percent"; current: number; previous: number | null };
export function buildReportMeasures(snapshot: ReportSnapshot): ReportMeasure[] {
  const groups = snapshot.groups;
  const sum = (metric: ReportMetric, period: ReportPeriod, field: keyof Pick<ReportGroup, "count" | "amount" | "paid" | "ordinary_count" | "overdue_count" | "overdue_balance"> = "count", status?: string, currency?: string) => {
    const scale = ["amount", "paid", "overdue_balance"].includes(field) ? 100 : 1;
    const matching = groups.filter(g => g.kind === metric && g.period === period && (!status || g.status === status) && (!currency || g.currency === currency));
    return matching.reduce((total, g) => total + Math.round(Number(g[field]) * scale), 0) / scale;
  };
  const result: ReportMeasure[] = [];
  const add = (metric: ReportMetric, label: string, section: string, field: "count" | "amount" | "paid" | "ordinary_count" | "overdue_count" | "overdue_balance" = "count", status?: string, currency?: string, drillStatus = status) => result.push({ key: [metric,field,status,currency].join("-"), label, section, metric, status: drillStatus, currency, format: ["amount", "paid", "overdue_balance"].includes(field) ? "money" : "number", current: sum(metric, isSnapshotMetric(metric) ? "snapshot" : "current", field, status, currency), previous: isSnapshotMetric(metric) ? null : sum(metric, "previous", field, status, currency) });
  const eligible = sum("occupancy", "snapshot"), occupied = sum("occupancy", "snapshot", "count", "OCCUPIED");
  add("occupancy", "Hyresbeståndets objekt", "Aktuell avtalsbeläggning");
  add("occupancy", "Objekt med aktuellt avtal", "Aktuell avtalsbeläggning", "count", "OCCUPIED");
  result.push({ key: "occupancy-share", label: "Aktuell avtalsbeläggning", section: "Aktuell avtalsbeläggning", metric: "occupancy", status: "OCCUPIED", format: "percent", current: rentalOccupancyRate(occupied, eligible), previous: null });
  add("occupancy", "Tillgängliga utan aktuellt avtal", "Aktuell avtalsbeläggning", "count", "AVAILABLE");
  add("occupancy", "Övriga utan aktuellt avtal", "Aktuell avtalsbeläggning", "count", "VACANT");
  add("units", "Totalt antal objekt", "Aktuellt bestånd");
  const total = sum("units", "snapshot"), rented = sum("units", "snapshot", "count", "RENTED");
  result.push({ key: "units-rented-share", label: "Andel med status Uthyrd", section: "Aktuellt bestånd", metric: "units", status: "RENTED", format: "percent", current: total ? Math.round(rented / total * 1000) / 10 : 0, previous: null });
  for (const status of [...new Set(groups.filter(g => g.kind === "units").map(g => g.status))].sort()) add("units", reportStatusLabel("units", status), "Aktuellt bestånd", "count", status);
  add("move_ins", "Slutförda inflyttningar", "Händelser under perioden");
  add("terminations", "Registrerade uppsägningar", "Händelser under perioden");
  add("listings", "Skapade annonser", "Händelser under perioden");
  add("work_orders", "Skapade arbetsorder", "Händelser under perioden");
  add("work_orders", "Rapporterad kostnad för periodens arbetsorder", "Händelser under perioden", "amount", undefined, "SEK");
  for (const metric of ["applications", "maintenance"] as const) {
    const section = metric === "applications" ? "Ansökningar skapade under perioden" : "Felanmälningar skapade under perioden";
    add(metric, "Totalt", section);
    for (const status of [...new Set(groups.filter(g => g.kind === metric).map(g => g.status))].sort()) add(metric, reportStatusLabel(metric, status), section, "count", status);
  }
  for (const currency of [...new Set(groups.filter(g => g.kind === "invoices").map(g => g.currency).filter((value): value is string => Boolean(value)))].sort()) {
    const section = `Fakturor med fakturadatum i perioden · ${currency}`;
    add("invoices", "Antal ordinarie fakturor", section, "ordinary_count", undefined, currency, "ordinary");
    add("invoices", "Fakturerat efter krediter", section, "amount", undefined, currency);
    add("invoices", "Inbetalt netto på dessa fakturor", section, "paid", undefined, currency);
    add("invoices", "Antal förfallna fakturor", section, "overdue_count", undefined, currency, "overdue");
    add("invoices", "Förfallet saldo i dag", section, "overdue_balance", undefined, currency, "overdue");
  }
  return result;
}
