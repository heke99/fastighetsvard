import { utcTimestampForClient } from "@/lib/utc-timestamp";

const stockholmLocalTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Stockholm",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function formatStockholmDateTimeInput(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const timestamp = utcTimestampForClient(value);
  if (!timestamp) return undefined;
  const date = new Date(timestamp);
  return Number.isFinite(date.getTime()) ? stockholmLocalTime.format(date).replace(" ", "T") : undefined;
}

export function parseStockholmDateTime(value: FormDataEntryValue | null): Date | undefined {
  if (!value) return undefined;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    throw new Error("Ange ett giltigt datum och klockslag.");
  }
  const localMinutesAsUtc = Date.parse(`${value}:00Z`);
  if (!Number.isFinite(localMinutesAsUtc)) throw new Error("Ange ett giltigt datum och klockslag.");
  const candidates = [1, 2].map((offset) => new Date(localMinutesAsUtc - offset * 3_600_000))
    .filter((date) => stockholmLocalTime.format(date) === value.replace("T", " "));
  if (candidates.length !== 1) {
    throw new Error("Välj ett giltigt och entydigt klockslag i svensk tid.");
  }
  return candidates[0];
}

/** Dates without a time are calendar days. Submission and response timestamps are UTC. */
export function stockholmDay(value: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return formatStockholmDateTimeInput(value)?.slice(0, 10) ?? "–";
}
