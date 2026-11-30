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

it("FAD-048/078: missing values are not a zero balance and currencies remain distinct",()=>{expect(formatInvoiceAmount("","SEK")).toBe("–");expect(formatInvoiceAmount("123.49","eur")).toMatch(/123,49\s+EUR/);expect([...unpaidInvoiceTotals([{currency:"SEK",totalAmount:"100.49",paidAmount:"0.49"},{currency:"EUR",totalAmount:"100.49",paidAmount:"0.50"}])]).toEqual([["SEK",100],["EUR",99.99]]);});

it("FAD-142: preserves valid trailing zero precision and fails closed on malformed or unsafe amounts",()=>{
 expect(formatInvoiceAmount("123.4900","SEK")).toMatch(/123,49\s+SEK/);
 expect(formatInvoiceAmount("123.491","SEK")).toBe("–");
 expect(formatInvoiceAmount("1e3","SEK")).toBe("–");
 expect(formatInvoiceAmount("9007199254740991","SEK")).toBe("–");
 expect(Number.isNaN(invoiceBalance("","0"))).toBe(true);
 expect(()=>unpaidInvoiceTotals([{currency:"SEK",totalAmount:"broken",paidAmount:"0"}])).toThrow("summeras säkert");
});
