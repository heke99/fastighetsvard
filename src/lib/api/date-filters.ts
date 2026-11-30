import { ApiError } from "@/lib/api/auth";

/** Calendar validation before Date normalizes an impossible day. A bare
 * calendar date keeps the historical UTC-midnight payment interpretation. */
export function parseApiDateFilter(value: string | null, parameter: string, mode: "date" | "timestamp" = "timestamp"): string | null {
  if (value === null || value === "") return null;
  const fail = (): never => { throw new ApiError(400,"invalid_date",`Ogiltigt datum för ${parameter}.`); };
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const timestamp = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i.test(value);
  if (!date && (mode === "date" || !timestamp)) return fail();
  const day=value.slice(0,10), calendar=new Date(day+"T00:00:00Z");
  if (!Number.isFinite(calendar.getTime()) || calendar.toISOString().slice(0,10)!==day) return fail();
  if (mode==="date") return day;
  const instant=new Date(value);
  if (!Number.isFinite(instant.getTime())) return fail();
  return instant.toISOString();
}
export function assertApiDateRange(from: string | null,to: string | null) {
  if (from && to && from>to) throw new ApiError(400,"invalid_date_range","Från-datum får inte ligga efter till-datum.");
}
