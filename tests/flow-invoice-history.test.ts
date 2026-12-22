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

it.each([
  ["SENT", true, 0, "Kreditfaktura"],
  ["CANCELLED", false, 0, "Makulerad"],
  ["CREDITED", false, 0, "Krediterad"],
  ["OVERDUE", false, 500, "Inget kvar att betala"],
  ["SENT", false, 0, "Att betala"],
])("K79/K80/K86 – %s, kredit %s, betalt %s", async (status, isCreditNote, paidAmount, label) => {
  vi.stubGlobal("React", React);
  const item = { id: "one", invoiceNumber: "A", status, isCreditNote, paidAmount, totalAmount: 500,
    currency: "SEK", invoiceDate: "2026-11-01", dueDate: "2026-12-01", ocr: "12345", bankgiro: "123-456",
    paymentAllocations: [], lines: [], creditNotes: [], statusHistory: [{createdAt:"2026-11-02T00:00:00Z"}] };
  mocks.one.mockResolvedValue(item);
  mocks.history.mockResolvedValue({ items: [item], total: 51 });
  const searchParams = Promise.resolve({ status: "unpaid", ar: "2026", manad: "11", sida: "2" });
  const list = renderToStaticMarkup(await InvoiceHistoryPage({ searchParams }));
  const detail = renderToStaticMarkup(await InvoicePage({ params: Promise.resolve({ id: "one" }), searchParams }));
  for (const html of [list, detail]) {
    expect(html).toContain(label);
    expect(html).toContain("status=unpaid&amp;ar=2026&amp;manad=11&amp;sida=2");
    expect(html.includes("Att betala")).toBe(label === "Att betala");
  }
  expect(detail.includes("OCR-nummer")).toBe(label === "Att betala");
  expect(detail.includes("Bankgiro")).toBe(label === "Att betala");
  expect(detail).not.toContain("Senaste betalningsuppgift");
  expect(detail).toContain("Senaste statusändring");
});
