const stockholmMonth = new Intl.DateTimeFormat("en", {
  timeZone: "Europe/Stockholm",
  year: "numeric",
  month: "numeric",
});

export function calculateEarliestEndDate(noticePeriodMonths: number, from: Date = new Date()): Date {
  if (!Number.isSafeInteger(noticePeriodMonths) || noticePeriodMonths < 0 || !Number.isFinite(from.getTime())) {
    throw new Error("Ogiltig uppsägningstid eller referensdag.");
  }
  const parts = stockholmMonth.formatToParts(from);
  const year = Number(parts.find(({ type }) => type === "year")?.value);
  const month = Number(parts.find(({ type }) => type === "month")?.value);
  const date = new Date(Date.UTC(year, month + noticePeriodMonths, 0));
  if (!Number.isFinite(date.getTime())) throw new Error("Ogiltigt slutdatum.");
  return date;
}
