import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const mocks = vi.hoisted(() => ({ documents: vi.fn(), inbox: vi.fn(), invoice: vi.fn(), user: vi.fn(), applications: vi.fn(), canFilterPerson: vi.fn(), rentalUnits: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/lib/permissions", () => ({ propertyScopeForPermission: () => null }));
vi.mock("@/lib/branding", () => ({ getBranding: () => ({ brandName: "FaddeBo" }) }));
vi.mock("@/lib/repositories/portal-document-catalog", () => ({ documentTypeLabels: { CONTRACT: "Hyresavtal", OTHER: "Övrigt" }, listMyDocumentPage: mocks.documents }));
vi.mock("@/lib/repositories/portal-inbox", () => ({ listMyInboxPage: mocks.inbox }));
vi.mock("@/lib/repositories/portal-records", () => ({ getMyInvoice: mocks.invoice, listMyRentalUnits: mocks.rentalUnits, UNPAID_INVOICE_STATUSES: ["SENT", "PARTIALLY_PAID", "OVERDUE", "REMINDED", "COLLECTION"] }));
vi.mock("@/lib/repositories/admin-records", () => ({ listAdminApplications: mocks.applications, canFilterAdminPerson: mocks.canFilterPerson }));

import DocumentsPage from "@/app/(portal)/mina-sidor/dokument/page";
import MessagesPage from "@/app/(portal)/mina-sidor/meddelanden/page";
import InvoicePage from "@/app/(portal)/mina-sidor/fakturor/[id]/page";
import AdminApplicationsPage from "@/app/admin/ansokningar/page";
import NewMaintenancePage from "@/app/(portal)/mina-sidor/felanmalan/ny/page";

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("React", React);
  mocks.user.mockResolvedValue({ personId: "person", organizationId: "org" });
});
afterEach(() => vi.unstubAllGlobals());

describe("portal navigation and payment rendering", () => {
  it("gives a resident without a current rental usable contact and history paths", async () => {
    mocks.rentalUnits.mockResolvedValue([]);
    const html = renderToStaticMarkup(await NewMaintenancePage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("Inget aktivt hyresobjekt hittades");
    expect(html).toContain('href="/kontakt"');
    expect(html).toContain('href="/mina-sidor/felanmalan"');
    expect(html).toContain("Använd jouruppgifterna för din fastighet");
    expect(html).not.toContain('name="locationId"');
  });
  it("retains the dashboard's active application filter in detail and pagination links", async () => {
    const person = "12345678-1234-1234-1234-123456789abc-fixture";
    mocks.canFilterPerson.mockResolvedValue(true);
    mocks.applications.mockResolvedValue({ applications: [{ id: "application", status: "UNDER_REVIEW", members: [], offers: [], listing: { title: "Bostaden" } }], total: 101 });
    const html = renderToStaticMarkup(await AdminApplicationsPage({ searchParams: Promise.resolve({ status: "active", person, sida: "2" }) }));
    expect(mocks.applications).toHaveBeenCalledWith("org", expect.objectContaining({ status: "active", personId: person, offset: 50 }));
    expect(html).toContain('value="active" selected=""');
    expect(html).toContain(`/admin/ansokningar/application?status=active&amp;person=${person}&amp;sida=2`);
    expect(html).toContain(`status=active&amp;person=${person}&amp;sida=3`);
  });
  it("still rejects a canonical text person ID when the actor cannot access that person", async () => {
    mocks.canFilterPerson.mockResolvedValue(false);
    await expect(AdminApplicationsPage({ searchParams: Promise.resolve({ person: "another-person-fixture" }) })).rejects.toThrow();
    expect(mocks.applications).not.toHaveBeenCalled();
  });
  it("preserves document filters and reaches a fifth page while showing actionable file controls", async () => {
    mocks.documents.mockResolvedValue({ items: [{ id: "doc", title: "Hyresavtal", type: "CONTRACT", hasFile: true, createdAt: "2026-11-28T12:00:00Z", version: 2 }], total: 231 });
    const html = renderToStaticMarkup(await DocumentsPage({ searchParams: Promise.resolve({ typ: "CONTRACT", q: "avtal", sida: "4" }) }));
    expect(mocks.documents).toHaveBeenCalledWith(4, "CONTRACT", "avtal");
    expect(html).toContain("typ=CONTRACT&amp;q=avtal&amp;sida=5");
    expect(html).toContain("/mina-sidor/dokument/doc/fil?ladda-ner=1");
    expect(html).toContain("Öppna Hyresavtal (ny flik)");
  });
  it("never presents a download for a document without a stored file", async () => {
    mocks.documents.mockResolvedValue({ items: [{ id: "missing", title: "Arkivpost", type: "OTHER", hasFile: false, createdAt: "2026-11-28T12:00:00Z", version: 1 }], total: 1 });
    const html = renderToStaticMarkup(await DocumentsPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("Ingen fil finns tillgänglig");
    expect(html).not.toContain("/missing/fil");
    expect(html).toContain('href="/kontakt"');
  });
  it("keeps unread items distinct and links to a focused item without marking a list read", async () => {
    mocks.inbox.mockResolvedValue({ items: [{ id: "notice", title: "Ny information", body: "Läs hela meddelandet", readAt: null, createdAt: "2026-11-28T12:00:00Z" }], total: 51 });
    const html = renderToStaticMarkup(await MessagesPage({ searchParams: Promise.resolve({ typ: "notiser", olasta: "1" }) }));
    expect(mocks.inbox).toHaveBeenCalledWith("notification", 1, true);
    expect(html).toContain("Oläst");
    expect(html).toContain("/mina-sidor/meddelanden/notice?typ=notiser&amp;olasta=1&amp;sida=1");
    expect(html).toContain("typ=notiser&amp;olasta=1&amp;sida=2");
    expect(html).not.toContain("Markerar som läst");
  });
  it.each([
    { status: "SENT", copy: true },
    { status: "PARTIALLY_PAID", copy: true },
    { status: "CANCELLED", copy: false },
    { status: "CREDITED", copy: false },
  ])("offers a payment amount copy only for payable invoices ($status)", async ({ status, copy }) => {
    mocks.invoice.mockResolvedValue({ id: "invoice", invoiceNumber: "2026-1", status, totalAmount: "1200.50", paidAmount: "200", currency: "SEK", vatAmount: 0,
      invoiceDate: "2026-11-01", dueDate: "2026-12-01", contract: null, lines: [], paymentAllocations: [], creditNotes: [], pdfUrl: null });
    const html = renderToStaticMarkup(await InvoicePage({ params: Promise.resolve({ id: "invoice" }) }));
    expect(html.includes("Kopiera Återstående belopp i SEK")).toBe(copy);
    expect(html).toContain("Ingen PDF finns tillgänglig");
  });
});
