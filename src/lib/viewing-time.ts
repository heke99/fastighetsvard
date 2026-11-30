const stockholmViewingTime = new Intl.DateTimeFormat("sv-SE", {
  dateStyle: "full",
  timeStyle: "short",
  timeZone: "Europe/Stockholm",
});

export function formatViewingDateTime(value: string | Date): string {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? stockholmViewingTime.format(value) : "Tid saknas";
  // PostgREST returns timestamp-without-time-zone columns without a UTC suffix.
  const timestamp = /(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(value) ? value : `${value}Z`;
  const instant = new Date(timestamp);
  return Number.isFinite(instant.getTime()) ? stockholmViewingTime.format(instant) : "Tid saknas";
}
