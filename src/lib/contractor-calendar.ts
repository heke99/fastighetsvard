const stockholmDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", year: "numeric", month: "2-digit", day: "2-digit" });
export function contractorToday(now = new Date()) { return stockholmDate.format(now); }
export function contractorCalendarPeriod(input: { month?: unknown; day?: unknown }, now = new Date()) {
  const today = contractorToday(now);
  const month = typeof input.month === "string" && /^(?:19\d{2}|[2-9]\d{3})-(?:0[1-9]|1[0-2])$/.test(input.month) && input.month <= "9998-12" ? input.month : today.slice(0, 7);
  const dayTime = typeof input.day === "string" ? Date.parse(input.day + "T00:00:00Z") : NaN;
  const day = typeof input.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.day) && input.day.startsWith(month + "-") && Number.isFinite(dayTime) && new Date(dayTime).toISOString().slice(0, 10) === input.day ? input.day : "";
  const start = new Date(`${month}-01T12:00:00Z`), next = new Date(start), previous = new Date(start);
  next.setUTCMonth(next.getUTCMonth() + 1); previous.setUTCMonth(previous.getUTCMonth() - 1);
  const numberOfDays = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  return { month, day, today, previous: previous.toISOString().slice(0, 7), next: next.toISOString().slice(0, 7), days: Array.from({ length: numberOfDays }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`), firstWeekday: (start.getUTCDay() + 6) % 7 };
}
