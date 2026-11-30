import { expect, it, vi } from "vitest";
import { parseAccountingEvent } from "@/lib/integrations/accounting-event";
import { processInboundAccountingWebhooks } from "@/lib/services/inbound-accounting";

const mocks = vi.hoisted(() => ({
  claim: vi.fn(), finish: vi.fn(), invoice: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/integrations/sync", () => ({ upsertExternalInvoice: mocks.invoice }));
vi.mock("@/lib/repositories/inbound-webhook-records", () => ({
  claimInboundAccountingWebhooks: mocks.claim,
  finishInboundWebhookEvent: mocks.finish,
  findInboundWebhookConnection: async () => ({ webhookSecret: "fixture" }),
}));

const invoice = {
  externalId: "i",
  invoiceNumber: "1",
  externalCustomerId: "c",
  invoiceDate: "2026-01-01",
  dueDate: "2026-02-01",
  totalAmount: 500,
  status: "sent",
};
const payment = { externalId: "p", externalInvoiceId: "i", amount: 500, currency: "SEK", paidAt: "2026-01-02" };
const customer = { externalId: "c", phone: "123" };

const documentedEvents: [string, unknown, string][] = [
  ...["created", "updated", "sent", "paid", "partially_paid", "overdue", "credited"]
    .map(suffix => [`invoice.${suffix}`, invoice, "invoice"] as [string, unknown, string]),
  ["credit_note.created", invoice, "invoice"],
  ["payment.created", payment, "payment"],
  ["payment.updated", payment, "payment"],
  ["customer.created", customer, "customer"],
  ["customer.updated", customer, "customer"],
  ["contract_reference.updated", { externalContractId: "a", contractNumber: "1" }, "contract"],
];

it.each(documentedEvents)("validates documented event %s", (type, data, kind) => {
  expect(parseAccountingEvent({ type, data })?.kind).toBe(kind);
});

it.each([
  ["invoice.random", invoice],
  ["invoice.sent", { ...invoice, dueDate: "2026-02-30" }],
  ["invoice.sent", { ...invoice, externalId: undefined }],
  ["invoice.sent", { ...invoice, status: undefined }],
  ["invoice.sent", { ...invoice, totalAmount: "500" }],
  ["payment.created", { ...payment, paidAt: undefined }],
  ["customer.updated", []],
])("rejects invalid or undocumented event %s", (type, data) => {
  expect(parseAccountingEvent({ type, data })).toBeNull();
});

it("discards an invalid event and reschedules a temporary write error", async () => {
  const invalid = { id: "invalid", organizationId: "o", provider: "test", leaseId: "x", payload: { type: "invoice.random", data: invoice } };
  const retry = { ...invalid, id: "retry", leaseId: "y", payload: { type: "invoice.sent", data: invoice } };
  mocks.claim.mockResolvedValueOnce([invalid, retry]);
  mocks.finish.mockResolvedValue(true);
  mocks.invoice.mockRejectedValueOnce(new Error("temporary database error"));
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    expect(await processInboundAccountingWebhooks()).toEqual({ processed: 0, discarded: 1, failed: 1 });
    expect(mocks.invoice).toHaveBeenCalledOnce();
    expect(mocks.finish).toHaveBeenCalledWith(invalid, "invalid_or_disabled_accounting_event", true);
    expect(mocks.finish).toHaveBeenCalledWith(retry, "accounting_processing_failed", false);
  } finally {
    log.mockRestore();
  }
});

it("FAD-047: webhook invoice source timestamp requires an offset",()=>{expect(parseAccountingEvent({type:"invoice.updated",data:{...invoice,sourceUpdatedAt:"2026-11-30T12:00:00"}})).toBeNull();expect(parseAccountingEvent({type:"invoice.updated",data:{...invoice,sourceUpdatedAt:"2026-11-30T12:00:00Z"}})?.kind).toBe("invoice");});
