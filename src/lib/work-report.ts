function numberField(form: FormData, name: string, required: boolean): number | undefined {
  const raw = form.get(name);
  if (raw === null || raw === "") {
    if (required) throw new Error("Ange arbetad tid.");
    return undefined;
  }
  if (typeof raw !== "string" || !/^\d+(?:[.,]\d{1,2})?$/.test(raw.trim())) throw new Error("Ange ett giltigt icke-negativt belopp eller antal timmar.");
  const value = Number(raw.trim().replace(",", "."));
  const maximum = name === "timeReported" ? 999999.99 : 100000000;
  if (!Number.isFinite(value) || value < 0 || value > maximum) throw new Error(name === "timeReported" ? "Arbetad tid får vara högst 999 999,99 timmar." : "Kostnaden får vara högst 100 000 000 kr.");
  return value;
}
function textField(form: FormData, name: string): string | undefined {
  const raw = form.get(name);
  if (raw != null && typeof raw !== "string") throw new Error("Arbetsrapporten innehåller ett ogiltigt textfält.");
  const value = typeof raw === "string" ? raw.trim() : "";
  if (value.length > 4000) throw new Error("Material och kommentar får vara högst 4 000 tecken vardera.");
  return value || undefined;
}
export function parseWorkReport(form: FormData) {
  return { timeReported: numberField(form, "timeReported", true)!, cost: numberField(form, "cost", false), materialsUsed: textField(form, "materialsUsed"), notes: textField(form, "notes") };
}
