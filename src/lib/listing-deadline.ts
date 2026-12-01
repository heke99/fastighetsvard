import { utcTimestampForClient } from "@/lib/utc-timestamp";

const stockholmOffset = new Intl.DateTimeFormat("en", {
  timeZone: "Europe/Stockholm",
  timeZoneName: "longOffset",
});

export function listingDeadline(date: string): string {
  const utcEvening = new Date(`${date}T20:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(utcEvening.getTime())
      || utcEvening.toISOString().slice(0, 10) !== date) {
    throw new Error("Ange ett giltigt datum för sista ansökningsdag.");
  }

  // Stockholm's offset has already settled by evening on clock-change days.
  const offset = stockholmOffset.formatToParts(utcEvening)
    .find(({ type }) => type === "timeZoneName")?.value.replace("GMT", "") || "+00:00";
  return new Date(`${date}T23:59:59.999${offset}`).toISOString();
}

export function formatListingDeadline(value: Date | string): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const day = utcTimestampForClient(value + "T00:00:00Z");
    return day ? value : "Datum saknas";
  }
  const timestamp = typeof value === "string" ? utcTimestampForClient(value) : undefined;
  const instant = typeof value === "string" ? (timestamp ? new Date(timestamp) : null) : value;
  return instant && Number.isFinite(instant.getTime()) ? instant.toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" }) : "Datum saknas";
}
