import { utcTimestampForClient } from "@/lib/utc-timestamp";

const stockholmViewingTime = new Intl.DateTimeFormat("sv-SE", {
  dateStyle: "full",
  timeStyle: "short",
  timeZone: "Europe/Stockholm",
});

export function formatViewingDateTime(value: string | Date): string {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? stockholmViewingTime.format(value) : "Tid saknas";
  const instant = utcTimestampForClient(value);
  return instant ? stockholmViewingTime.format(new Date(instant)) : "Tid saknas";
}
