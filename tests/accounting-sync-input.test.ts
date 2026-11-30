import { describe, expect, it } from "vitest";
import { invoiceSyncSchema, paymentSyncSchema } from "@/lib/api/accounting-sync-input";

const invoice = { external_system: "accounting", external_id: "invoice-1", invoice_number: "1", external_customer_id: "customer-1", invoice_date: "2026-11-28", due_date: "2026-12-28", total_amount: 100, status: "sent" };
const payment = { external_system: "accounting", external_id: "payment-1", external_invoice_id: "invoice-1", amount: 100, paid_at: "2026-11-28T10:00:00Z" };
describe("accounting push validation before any domain write", () => {
  it.each([
    { external_system: " " }, { external_id: " " }, { invoice_number: " " },
    { external_customer_id: " " }, { external_contract_id: "" }, { credits_external_invoice_id: "" },
    { invoice_date: "2026-02-30" }, { due_date: "invalid" }, { period_start: "2026-13-01" },
    { period_end: "2026-11-31" }, { source_updated_at: "yesterday" },
    { total_amount: Infinity }, { vat_amount: 1e13 }, { paid_amount: -1e13 },
    { currency: "SEKK" }, { reference: "x".repeat(501) },
    { lines: [{ description: " ", quantity: 1, unit_price: 100, vat_rate: 25, amount: 100 }] },
    { lines: [{ description: "Test", quantity: 1, unit_price: 1e13, vat_rate: 25, amount: 100 }] },
  ])("rejects invalid invoice fields %o", fields => expect(invoiceSyncSchema.safeParse({invoices:[{...invoice,...fields}]}).success).toBe(false));
  it.each([
    { external_system: " " }, { external_id: " " }, { external_invoice_id: " " },
    { paid_at: "2026-02-30" }, { amount: Infinity }, { amount: 1e13 },
    { currency: "SEKK" }, { method: "x".repeat(501) }, { reference: "x".repeat(501) },
  ])("rejects invalid payment fields %o", fields => expect(paymentSyncSchema.safeParse({payments:[{...payment,...fields}]}).success).toBe(false));
  it("keeps valid monetary values and normalizes currency", () => {
    expect(invoiceSyncSchema.parse({invoices:[{...invoice,currency:"sek",paid_amount:0}]}).invoices[0]).toMatchObject({currency:"SEK",paid_amount:0});
    expect(paymentSyncSchema.parse({payments:[payment]}).payments[0].currency).toBe("SEK");
  });
  it("rejects a mixed batch containing an invalid row before it can be processed", () => {
    expect(paymentSyncSchema.safeParse({payments:[payment,{...payment,paid_at:"wrong"}]}).success).toBe(false);
  });
});

it("FAD-047: invoice source ordering timestamps are unambiguous in every runtime zone",()=>{for(const source_updated_at of ["2026-11-30","2026-11-30T12:00:00"])expect(invoiceSyncSchema.safeParse({invoices:[{...invoice,source_updated_at}]}).success).toBe(false);expect(invoiceSyncSchema.parse({invoices:[{...invoice,source_updated_at:"2026-11-30T12:00:00+01:00"}]}).invoices[0].source_updated_at).toBe("2026-11-30T12:00:00+01:00");});
