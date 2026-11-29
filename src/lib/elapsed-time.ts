/** PostgreSQL timestamp-without-time-zone values in this app represent UTC. */
export function elapsedTimeLabel(value: string, now = new Date()): string {
  const timestamp = Date.parse(/(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(value) ? value : `${value}Z`);
  if (!Number.isFinite(timestamp)) return "Tidpunkt saknas";
  const seconds = Math.max(0, (now.getTime() - timestamp) / 1000);
  if (seconds < 60) return "För mindre än en minut sedan";
  const formatter = new Intl.RelativeTimeFormat("sv-SE", { numeric: "always" });
  if (seconds < 3600) return formatter.format(-Math.floor(seconds / 60), "minute");
  if (seconds < 86400) return formatter.format(-Math.floor(seconds / 3600), "hour");
  return formatter.format(-Math.floor(seconds / 86400), "day");
}
