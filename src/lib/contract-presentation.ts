import { utcTimestampForClient } from "@/lib/utc-timestamp";

const labels: Readonly<Record<string, string>> = { RESIDENTIAL: "Bostad", COMMERCIAL: "Lokal", PARKING: "Parkering", STORAGE: "Förråd" };
export function contractTypeLabel(type: string): string {
  return Object.hasOwn(labels, type) ? labels[type] : type || "Okänd avtalstyp";
}

function calendarDate(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const day = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || (value.length !== 10 && !utcTimestampForClient(value))) return undefined;
  const date = new Date(day + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day ? day : undefined;
}

/** Calendar days are inclusive. Confirmed notice can shorten a fixed term. */
export function contractEffectiveEnd(contract: {endDate?: unknown; confirmedTerminationEndsOn?: unknown}) {
  const end = calendarDate(contract.endDate);
  const notice = calendarDate(contract.confirmedTerminationEndsOn);
  return notice && (!end || notice < end) ? notice : end;
}

export function contractDateLabel(value: unknown): string {
  return calendarDate(value) ?? "Datum saknas";
}

/** Display date-period facts without overriding the database lifecycle status. */
export function contractPeriodNotice(contract: { status?: string; isCurrentTenancy?: boolean; startDate?: unknown; endDate?: unknown }, now = new Date()): string | null {
  if (contract.status !== "ACTIVE" || contract.isCurrentTenancy !== false) return null;
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const start = calendarDate(contract.startDate);
  const end = calendarDate(contract.endDate);
  if ((contract.startDate != null && !start) || (contract.endDate != null && !end) || (start && end && end < start)) {
    return "Avtalsperioden kan inte verifieras. Kontakta uthyraren.";
  }
  if (start && start > today) return "Avtalsperioden har ännu inte börjat. Tillträde " + start + ".";
  if (end && end < today) return "Avtalsperioden har passerat. Kontakta uthyraren om statusen behöver uppdateras.";
  return null;
}

export function isTerminationDue(value: unknown, now = Date.now()): boolean {
  const lastDay = calendarDate(value);
  if (!lastDay || !Number.isFinite(now)) return false;
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" }).format(now);
  return lastDay < today;
}

const terminationLabels: Readonly<Record<string, string>> = { REQUESTED: "Begärd – väntar på bekräftelse", CONFIRMED: "Bekräftad", INSPECTION_BOOKED: "Besiktning bokad", COMPLETED: "Slutförd", CANCELLED: "Återtagen" };
export function terminationStatusLabel(status: unknown) {
  return typeof status === "string" && Object.hasOwn(terminationLabels, status) ? terminationLabels[status] : "Okänd status – kontrollera med uthyraren";
}
