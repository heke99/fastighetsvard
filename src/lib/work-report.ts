function numberField(form: FormData, name: string, required: boolean): number | undefined {
  const raw = form.get(name);
  if (raw === null || raw === "") {
    if (required) throw new Error("Ange arbetad tid.");
    return undefined;
  }
  if (typeof raw !== "string" || !/^\d+(?:[.,]\d{1,2})?$/.test(raw.trim())) throw new Error("Ange ett giltigt icke-negativt belopp eller antal timmar.");
  const value = Number(raw.trim().replace(",", "."));
  if (!Number.isFinite(value) || value < 0 || value > 100000000) throw new Error("Ogiltigt värde.");
  return value;
}
export function parseWorkReport(form: FormData) {
  return {timeReported:numberField(form,"timeReported",true)!,cost:numberField(form,"cost",false),materialsUsed:String(form.get("materialsUsed") ?? "").trim() || undefined,notes:String(form.get("notes") ?? "").trim() || undefined};
}
