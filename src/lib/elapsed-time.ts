import { utcTimestampForClient } from "@/lib/utc-timestamp";

/** PostgreSQL timestamp-without-time-zone values in this app represent UTC. */
export function elapsedTimeLabel(value: string, now = new Date()): string {
  const instant = utcTimestampForClient(value);
  if (!instant || !Number.isFinite(now.getTime())) return "Tidpunkt saknas";
  const timestamp = Date.parse(instant);
  const seconds = Math.max(0, (now.getTime() - timestamp) / 1000);
  if (seconds < 60) return "För mindre än en minut sedan";
  const formatter = new Intl.RelativeTimeFormat("sv-SE", { numeric: "always" });
  if (seconds < 3600) return formatter.format(-Math.floor(seconds / 60), "minute");
  if (seconds < 86400) return formatter.format(-Math.floor(seconds / 3600), "hour");
  return formatter.format(-Math.floor(seconds / 86400), "day");
}
