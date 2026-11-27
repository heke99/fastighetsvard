import { describe, expect, it } from "vitest";
import { formatInvoiceAmount, invoiceBalance, unpaidInvoiceTotals } from "@/lib/invoice-money";

describe("invoice amounts", () => {
  it("preserves paid and remaining cents", () => {
    expect(invoiceBalance("10.20", "10.10")).toBe(0.1);
    expect(formatInvoiceAmount("123.49", "SEK")).toMatch(/123,49\s+SEK/);
    expect(formatInvoiceAmount(invoiceBalance("100.00", "99.51"), "EUR")).toMatch(/0,49\s+EUR/);
  });

  it("keeps unpaid subtotals separate by currency", () => {
    expect([...unpaidInvoiceTotals([
      { currency: "EUR", totalAmount: "0.20", paidAmount: "0.10" },
      { currency: "eur", totalAmount: "0.20", paidAmount: "0.00" },
      { currency: "SEK", totalAmount: "2.18", paidAmount: "0.01" },
    ])]).toEqual([["EUR", 0.3], ["SEK", 2.17]]);
  });
});
