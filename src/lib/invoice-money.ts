function invoiceMinorUnits(amount: number | string): number {
  if (typeof amount !== "number" && typeof amount !== "string") return NaN;
  if (typeof amount === "string" && !/^-?\d+(?:\.\d{1,2}0*)?$/.test(amount.trim())) return NaN;
  const value = Number(amount);
  if (!Number.isFinite(value)) return NaN;
  // Database currency values have two fractional digits. Round symmetrically
  // and refuse values outside the safe integer range.
  const minor = Math.sign(value) * Math.round(Math.abs(value) * 100);
  return Number.isSafeInteger(minor) ? minor : NaN;
}

export function invoiceBalance(total: number | string, paid: number | string): number {
  return (invoiceMinorUnits(total) - invoiceMinorUnits(paid)) / 100;
}

export function formatInvoiceAmount(amount: number | string, currency: string): string {
  if (typeof amount !== "number" && typeof amount !== "string") return "–";
  if (typeof amount === "string" && !/^-?\d+(?:\.\d{1,2}0*)?$/.test(amount.trim())) return "–";
  const value = Number(amount);
  if (!Number.isFinite(value) || !Number.isSafeInteger(invoiceMinorUnits(amount)) || typeof currency !== "string" || !/^[A-Za-z]{3}$/.test(currency)) return "–";

  return new Intl.NumberFormat("sv-SE", {
    style: "currency",
    currency: currency.toUpperCase(),
    currencyDisplay: "code",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function unpaidInvoiceTotals(invoices: Array<{
  currency: string;
  totalAmount: number | string;
  paidAmount: number | string;
}>): Map<string, number> {
  const totals = new Map<string, number>();
  for (const invoice of invoices) {
    const currency = invoice.currency.toUpperCase();
    const remaining = invoiceMinorUnits(invoice.totalAmount) - invoiceMinorUnits(invoice.paidAmount);
    const next = (totals.get(currency) ?? 0) + remaining;
    if (!/^[A-Z]{3}$/.test(currency) || !Number.isSafeInteger(next)) throw new Error("Fakturans belopp eller valuta kan inte summeras säkert.");
    totals.set(currency, next);
  }
  return new Map([...totals].map(([currency, minorUnits]) => [currency, minorUnits / 100]));
}
