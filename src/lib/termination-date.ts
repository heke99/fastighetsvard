const stockholmMonth = new Intl.DateTimeFormat("en", {
  timeZone: "Europe/Stockholm",
  year: "numeric",
  month: "numeric",
});

export function calculateEarliestEndDate(noticePeriodMonths: number, from: Date = new Date()): Date {
  const parts = stockholmMonth.formatToParts(from);
  const year = Number(parts.find(({ type }) => type === "year")?.value);
  const month = Number(parts.find(({ type }) => type === "month")?.value);
  return new Date(Date.UTC(year, month + noticePeriodMonths, 0));
}
