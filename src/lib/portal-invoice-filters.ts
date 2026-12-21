export interface PortalInvoiceFilters { status: "all" | "unpaid" | "paid"; year: string; month: string }
export function parsePortalInvoiceFilters(input: { status?: string; ar?: string; manad?: string }): PortalInvoiceFilters {
  const year = typeof input.ar === "string" && /^\d{4}$/.test(input.ar) && Number(input.ar) >= 1900 && Number(input.ar) <= 9998 ? input.ar : "";
  const month = year && typeof input.manad === "string" && /^(0[1-9]|1[0-2])$/.test(input.manad) ? input.manad : "";
  return { status: input.status === "unpaid" || input.status === "paid" ? input.status : "all", year, month };
}
export function invoiceDateRange(filters: PortalInvoiceFilters) {
  if (!filters.year) return null;
  const year = Number(filters.year), month = Number(filters.month || 1);
  const next = filters.month ? new Date(Date.UTC(year, month, 1)) : new Date(Date.UTC(year + 1, 0, 1));
  return { from: `${filters.year}-${filters.month || "01"}-01`, until: next.toISOString().slice(0, 10) };
}

export function invoiceQuery(filters: PortalInvoiceFilters, page = 1) {
  return { status: filters.status, ...(filters.year ? { ar: filters.year } : {}),
    ...(filters.month ? { manad: filters.month } : {}), ...(page > 1 ? { sida: String(page) } : {}) };
}
