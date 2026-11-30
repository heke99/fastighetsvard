function invoiceMinorUnits(amount: number | string): number {
  return Math.round(Number(amount) * 100);
}

export function invoiceBalance(total: number | string, paid: number | string): number {
  return (invoiceMinorUnits(total) - invoiceMinorUnits(paid)) / 100;
}

export function formatInvoiceAmount(amount: number | string, currency: string): string {
  if (typeof amount === "string" && !amount.trim()) return "–";
  const value = Number(amount);
  if (!Number.isFinite(value) || !/^[A-Za-z]{3}$/.test(currency)) return "–";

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
    totals.set(currency, (totals.get(currency) ?? 0) + remaining);
  }
  return new Map([...totals].map(([currency, minorUnits]) => [currency, minorUnits / 100]));
}
