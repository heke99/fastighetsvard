import { afterEach, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import InvoiceHistoryPage from "@/app/(portal)/mina-sidor/fakturor/page";
import InvoicePage from "@/app/(portal)/mina-sidor/fakturor/[id]/page";

const mocks = vi.hoisted(() => ({ one: vi.fn(), history: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => ({ personId: "person", organizationId: "org" }) }));
vi.mock("@/lib/repositories/invoice-files", () => ({ listAvailableOwnedInvoicePdfIds: async () => new Set() }));
vi.mock("@/lib/repositories/portal-records", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/repositories/portal-records")>(),
  getMyInvoice: mocks.one, listMyInvoiceHistoryPage: mocks.history,
}));
afterEach(() => vi.unstubAllGlobals());

it("F02 – en kredit och en nollpost ger inget belopp att betala", async () => {
  vi.stubGlobal("React", React);
  const credit = {
    id: "credit", isCreditNote: true, invoiceNumber: "C1", status: "SENT",
    invoiceDate: "2026-11-01", dueDate: "2026-12-01", totalAmount: 500, paidAmount: 0,
    currency: "SEK", pdfUrl: null, statusHistory: [], paymentAllocations: [], lines: [], creditNotes: [],
  };
  const settled = { ...credit, id: "settled", invoiceNumber: "S2", paidAmount: 4000,
    totalAmount: 4000, isCreditNote: false, status: "OVERDUE" };
  mocks.one.mockResolvedValue(credit);
  mocks.history.mockResolvedValue({ items: [credit, settled], total: 2 });
  const html = renderToStaticMarkup(await InvoiceHistoryPage({ searchParams: Promise.resolve({}) }));
  const detail = renderToStaticMarkup(await InvoicePage({ params: Promise.resolve({ id: "credit" }) }));
  expect(detail).not.toContain("Kopiera Återstående belopp i SEK");
  expect(html).toContain("C1");
  expect(html).toContain("S2");
  expect(html.match(/Obetalt bland[^<]*/)?.[0]).toBeUndefined();
});

it("F02 keeps different currencies separate and excludes closed balances", async () => {
  const { payableInvoice, invoiceBalance, unpaidInvoiceTotals } = await import("@/lib/invoice-money");
  const { UNPAID_INVOICE_STATUSES } = await import("@/lib/repositories/portal-records");
  const debit = { status: "PARTIALLY_PAID", isCreditNote: false, totalAmount: 1200, paidAmount: 200, currency: "SEK" };
  const visible = [debit, {...debit, currency: "EUR", totalAmount: 300}, {...debit, isCreditNote: true},
    {...debit, status: "CANCELLED"}, {...debit, paidAmount: 1201}, {...debit, paidAmount: 1200}]
    .filter(i => payableInvoice(i.status, i.isCreditNote, invoiceBalance(i.totalAmount,i.paidAmount), UNPAID_INVOICE_STATUSES));
  expect(visible).toHaveLength(2);
  expect([...unpaidInvoiceTotals(visible)]).toEqual([["SEK", 1000], ["EUR", 100]]);
});
