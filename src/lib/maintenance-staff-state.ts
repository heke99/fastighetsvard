export const maintenanceDueFilters = {
  all: "Alla servicefrister", none: "Utan servicefrist", set: "Med servicefrist",
  upcoming: "Idag och kommande", overdue: "Förfallna i öppna ärenden",
} as const;
export type MaintenanceDueFilter = keyof typeof maintenanceDueFilters;
export type MaintenanceDueState = "none" | "upcoming" | "today" | "overdue" | "closed";

export function parseMaintenanceDueFilter(value: unknown): MaintenanceDueFilter {
  return typeof value === "string" && Object.hasOwn(maintenanceDueFilters, value) ? value as MaintenanceDueFilter : "all";
}

/** A calendar day, never the browser's time zone or an inferred priority timer. */
export function parseMaintenanceDueDate(value: unknown): string | null | undefined {
  if (value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "0001-01-01") return undefined;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : undefined;
}

export function maintenanceDueLabel(date: string | null, state: MaintenanceDueState): string {
  if (!date || state === "none") return "Ingen servicefrist satt";
  if (state === "overdue") return `Servicefrist passerad: ${date}`;
  if (state === "today") return `Servicefrist idag: ${date}`;
  if (state === "closed") return `Servicefrist ${date} · Ärendet avslutat`;
  return `Kommande servicefrist: ${date}`;
}

/** The command supplies this day, so feedback does not depend on a browser clock. */
export function maintenanceCalendarDay(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function maintenanceDueStateAt(date: string | null, today: string, closed = false): MaintenanceDueState {
  if (!date) return "none";
  if (closed) return "closed";
  if (date < today) return "overdue";
  return date === today ? "today" : "upcoming";
}

export type MaintenanceDueFormState = {
  message?: string;
  requiresReload?: boolean;
} & ({ status: "idle" | "error"; serviceDueDate?: never; serviceDueVersion?: never; serviceDueToday?: never }
  | { status: "success"; serviceDueDate: string | null; serviceDueVersion: number; serviceDueToday: string });

export type MaintenanceReadState = { status: "success" | "error"; message?: string; requiresReload?: boolean };
