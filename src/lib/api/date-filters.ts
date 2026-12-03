import { ApiError } from "@/lib/api/auth";

const calendarDate = /^\d{4}-\d{2}-\d{2}$/;

/** Calendar validation before Date normalizes an impossible day. A bare
 * calendar date is normalized to its start in UTC for timestamp filters. */
export function parseApiDateFilter(value: string | null, parameter: string, mode: "date" | "timestamp" = "timestamp"): string | null {
  if (value === null || value === "") return null;
  const fail = (): never => { throw new ApiError(400,"invalid_date",`Ogiltigt datum för ${parameter}.`); };
  const date = calendarDate.test(value);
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

function parseTimestampBound(input: string | null, parameter: string, followingDay = false) {
  const iso = parseApiDateFilter(input, parameter);
  if (!iso) return null;

  const instant = new Date(iso);
  if (instant.getUTCFullYear() < 1) throw new ApiError(400, "invalid_date", `Ogiltigt datum för ${parameter}.`);
  if (followingDay) instant.setUTCDate(instant.getUTCDate() + 1);

  // Date keeps milliseconds. Keep the remaining accepted precision for PostgreSQL.
  const fraction = /\.\d{3}(\d{1,3})/.exec(input ?? "")?.[1]?.padEnd(3, "0") ?? "";
  // PostgreSQL uses an unsigned year for the day following 9999-12-31.
  const value = instant.toISOString().replace(/^\+0/, "").replace(/Z$/, `${fraction}Z`);
  return { value, time: instant.getTime(), microseconds: Number(fraction) };
}

/** A calendar end date includes its whole UTC day. An explicit instant stays inclusive. */
export function parseApiTimestampRange(fromInput: string | null, toInput: string | null) {
  const exclusive = toInput !== null && calendarDate.test(toInput);
  const from = parseTimestampBound(fromInput, "from");
  const to = parseTimestampBound(toInput, "to", exclusive);
  if (from && to) {
    const comparison = from.time - to.time || from.microseconds - to.microseconds;
    if (comparison > 0 || (exclusive && comparison === 0)) {
      throw new ApiError(400, "invalid_date_range", "Från-datum får inte ligga efter till-datum.");
    }
  }
  return {
    from: from?.value ?? null,
    to: to ? { value: to.value, operator: exclusive ? "lt" as const : "lte" as const } : null,
  };
}
