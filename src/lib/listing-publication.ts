import { listingDeadline } from "./listing-deadline";

export function listingPublicationBlockers(input: { deadline: string; unitStatus?: string; category: string }, now = Date.now()): string[] {
  const blockers: string[] = [];
  if (input.deadline) {
    try { if (Date.parse(listingDeadline(input.deadline)) <= now) blockers.push("Sista ansökningsdagen har passerat"); }
    catch { blockers.push("Ogiltig sista ansökningsdag"); }
  }
  if (input.unitStatus && ["RESERVED", "CONTRACT_SENT", "SOLD", "RENOVATING", "BLOCKED", "NOT_RENTABLE", "ARCHIVED"].includes(input.unitStatus)) blockers.push("Objektets status tillåter inte publik visning");
  if (!["RENTAL", "COMMERCIAL"].includes(input.category)) blockers.push("Annonskategorin ingår inte i den publika katalogen");
  return blockers;
}

/** Mirror the positive amount and precision constraints of the listing commands. */
export function hasPublishableAmount(override: string, fallback: string | number | null | undefined, category: string): boolean {
  const value = override.trim() ? override : fallback;
  if (value == null) return false;
  const normalized = String(value).trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return false;
  const amount = Number(normalized);
  return Number.isFinite(amount) && amount > 0 && amount <= (category === "SALE" ? 999_999_999_999.99 : 9_999_999_999.99);
}
