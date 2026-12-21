function invoiceMinorUnits(amount: number | string): number {
  if (typeof amount === "string") {
    const match = /^(-?)(\d+)(?:\.(\d{1,2})0*)?$/.exec(amount.trim());
    if (!match) return NaN;
    // Convert decimal text before floating-point arithmetic so high-value
    // valid cent amounts cannot silently round to a different amount.
    const whole = match[2].replace(/^0+(?=\d)/, "");
    if (whole.length > 14) return NaN;
    const minor = BigInt(whole) * BigInt(100) + BigInt((match[3] ?? "").padEnd(2, "0"));
    if (minor > BigInt(Number.MAX_SAFE_INTEGER)) return NaN;
    return (match[1] ? -1 : 1) * Number(minor);
  }
  if (typeof amount !== "number" || !Number.isFinite(amount)) return NaN;
  const minor = Math.sign(amount) * Math.round(Math.abs(amount) * 100);
  return Number.isSafeInteger(minor) ? minor : NaN;
}

function minorUnitsAsNumber(minor: number): number {
  if (!Number.isSafeInteger(minor)) return NaN;
  const amount = minor / 100;
  // Numeric callers (including clipboard formatting) must not receive a
  // decimal representation that has lost a cent even if the integer was safe.
  return invoiceMinorUnits(amount) === minor && invoiceMinorUnits(String(amount)) === minor ? amount : NaN;
}

export function invoiceBalance(total: number | string, paid: number | string): number {
  return minorUnitsAsNumber(invoiceMinorUnits(total) - invoiceMinorUnits(paid));
}

export function formatInvoiceAmount(amount: number | string, currency: string): string {
  const minor = invoiceMinorUnits(amount);
  if (!Number.isSafeInteger(minor) || typeof currency !== "string" || !/^[A-Za-z]{3}$/.test(currency)) return "–";
  const formatter = new Intl.NumberFormat("sv-SE", {
    style: "currency",
    currency: currency.toUpperCase(),
    currencyDisplay: "code",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const absolute = Math.abs(minor);
  const whole = Math.floor(absolute / 100) * (minor < 0 ? -1 : 1);
  const fraction = String(absolute % 100).padStart(2, "0");
  return formatter.formatToParts(whole).map(part => part.type === "fraction" ? fraction : part.value).join("");
}

export function unpaidInvoiceTotals(invoices: Array<{
  currency: string;
  totalAmount: number | string;
  paidAmount: number | string;
}>): Map<string, number> {
  const totals = new Map<string, number>();
  for (const invoice of invoices) {
    const currency = typeof invoice.currency === "string" ? invoice.currency.toUpperCase() : "";
    const remaining = invoiceMinorUnits(invoice.totalAmount) - invoiceMinorUnits(invoice.paidAmount);
    const next = (totals.get(currency) ?? 0) + remaining;
    if (!/^[A-Z]{3}$/.test(currency) || !Number.isSafeInteger(remaining) || !Number.isSafeInteger(next)) throw new Error("Fakturans belopp eller valuta kan inte summeras säkert.");
    totals.set(currency, next);
  }
  return new Map([...totals].map(([currency, minorUnits]) => {
    const amount = minorUnitsAsNumber(minorUnits);
    if (!Number.isFinite(amount)) throw new Error("Fakturans belopp eller valuta kan inte summeras säkert.");
    return [currency, amount];
  }));
}

/** Mirrors the hasOpenDebit filter and status scope used before database pagination. */
export function payableInvoice(status: string, isCreditNote: boolean, remaining: number, statuses: readonly string[]) {
  return !isCreditNote && statuses.includes(status) && Number.isFinite(remaining) && remaining > 0;
}
