import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const mocks = vi.hoisted(() => ({ documents: vi.fn(), inbox: vi.fn(), invoice: vi.fn(), invoiceHistory: vi.fn(), invoicePdfs: vi.fn(), user: vi.fn(), applications: vi.fn(), canFilterPerson: vi.fn(), rentalUnits: vi.fn(), profile: vi.fn(), contract: vi.fn(), signingSource: vi.fn(), signingEvidence: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/lib/permissions", () => ({ propertyScopeForPermission: () => null }));
vi.mock("@/lib/branding", () => ({ getBranding: () => ({ brandName: "FaddeBo" }) }));
vi.mock("@/lib/repositories/portal-document-catalog", () => ({ documentTypeLabels: { CONTRACT: "Hyresavtal", OTHER: "Övrigt" }, listMyDocumentPage: mocks.documents }));
vi.mock("@/lib/repositories/portal-inbox", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/repositories/portal-inbox")>(), getMyInboxUnreadCounts: async () => ({messages:0, notifications:0}), listMyInboxPage: mocks.inbox }));
vi.mock("@/lib/repositories/invoice-files", () => ({ listAvailableOwnedInvoicePdfIds: mocks.invoicePdfs }));
vi.mock("@/lib/repositories/portal-records", () => ({ listMyContracts: async () => [await mocks.contract()], listMyInvoiceHistoryPage: mocks.invoiceHistory, getMyContract: mocks.contract, getMyInvoice: mocks.invoice, getMyProfile: mocks.profile, listMyRentalUnits: mocks.rentalUnits, UNPAID_INVOICE_STATUSES: ["SENT", "PARTIALLY_PAID", "OVERDUE", "REMINDED", "COLLECTION"] }));
vi.mock("@/lib/repositories/portal-signing-status", () => ({
  getMySigningStatuses: async (ids: string[]) => new Map(await Promise.all(ids.map(async id => [id, await mocks.signingSource(id)] as const))),
}));
vi.mock("@/lib/repositories/contract-signing-source", () => ({ getCurrentSigningSource: mocks.signingSource, getMySigningEvidence: mocks.signingEvidence }));
vi.mock("@/app/(portal)/mina-sidor/avtal/[id]/forms", async importOriginal => ({
  ...await importOriginal<typeof import("@/app/(portal)/mina-sidor/avtal/[id]/forms")>(),
  SignContractForm: () => React.createElement("button", null, "Skicka signeringskod"),
}));
vi.mock("@/lib/repositories/admin-records", () => ({ listAdminApplications: mocks.applications, canFilterAdminPerson: mocks.canFilterPerson }));

import DocumentsPage from "@/app/(portal)/mina-sidor/dokument/page";
import MessagesPage from "@/app/(portal)/mina-sidor/meddelanden/page";
import InvoiceHistoryPage from "@/app/(portal)/mina-sidor/fakturor/page";
import InvoicePage from "@/app/(portal)/mina-sidor/fakturor/[id]/page";
import AdminApplicationsPage from "@/app/admin/ansokningar/page";
import NewMaintenancePage from "@/app/(portal)/mina-sidor/felanmalan/ny/page";
import ContractDetailPage from "@/app/(portal)/mina-sidor/avtal/[id]/page";

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("React", React);
  mocks.user.mockResolvedValue({ personId: "person", organizationId: "org" });
  mocks.invoicePdfs.mockResolvedValue(new Set());
  mocks.profile.mockResolvedValue({ phone: "0701234567" });
  mocks.signingSource.mockResolvedValue(null);
  mocks.signingEvidence.mockResolvedValue(null);
});
afterEach(() => vi.unstubAllGlobals());

describe("portal navigation and payment rendering", () => {
  const contractWithParties = (status: string, ownSignedAt: string | null) => ({
    id: "contract", contractNumber: "UX230", status, type: "RESIDENTIAL", rent: 5000,
    startDate: "2026-12-01", endDate: null, noticePeriodMonths: 3, isCurrentTenancy: false,
    unit: { address: "Testgatan 1", city: "Teststad", property: { name: "Testfastigheten" } },
    documents: [], terminations: [], parties: [
      { id: "own-party", personId: "person", role: "TENANT", signedAt: ownSignedAt, person: { firstName: "Egen", lastName: "Part" } },
      { id: "other-party", personId: "other", role: "CO_TENANT", signedAt: "2026-11-28T22:30:00", person: { firstName: "Annan", lastName: "Part" } },
    ],
  });
  it.each([
    { status: "PARTIALLY_SIGNED", next: "Signeringen väntar på övriga avtalsparter" },
    { status: "SIGNED", next: "Uthyraren slutför avtalet innan det blir aktivt" },
    { status: "ACTIVE", next: "Avtalet är aktivt" },
  ])("renders the own persisted signature receipt on a fresh server request ($status)", async ({ status, next }) => {
    mocks.contract.mockResolvedValue(contractWithParties(status, "2026-11-28T23:30:00"));
    const html = renderToStaticMarkup(await ContractDetailPage({ params: Promise.resolve({ id: "contract" }) }));
    expect(html).toContain('role="status"');
    expect(html).toContain("Du har signerat avtalet.");
    expect(html).toContain("29 november 2026");
    expect(html).toContain("00:30");
    expect(html).toContain(next);
    expect(html).not.toContain("Verifiera och signera");
  });
  it("does not turn another party's signature into the current person's receipt", async () => {
    mocks.contract.mockResolvedValue(contractWithParties("PARTIALLY_SIGNED", null));
    const html = renderToStaticMarkup(await ContractDetailPage({ params: Promise.resolve({ id: "contract" }) }));
    expect(html).not.toContain("Du har signerat avtalet.");
    expect(html).toContain("Ej signerad");
  });
  it("F24 explains optional signatures in both contract views", async () => {
    const { default: Contracts } = await import("@/app/(portal)/mina-sidor/avtal/page");
    const contract = contractWithParties("PARTIALLY_SIGNED", null);
    Object.assign(contract.parties[0], { requiredSignature: false });
    mocks.contract.mockResolvedValue(contract);
    mocks.signingSource.mockResolvedValue({ versionId: "v1", versionNumber: 1, assets: [], canSign: false });
    const detail = await ContractDetailPage({ params: Promise.resolve({ id: "contract" }) });
    for (const view of [detail, await Contracts()]) {
      const html = renderToStaticMarkup(view);
      expect(html).toContain("Din underskrift behövs inte.");
      expect(html).not.toContain("Signering är inte tillgänglig");
      expect(html).not.toContain("Verifiera och signera");
    }
  });
  it("renders the signing form without requesting finalized evidence for a pending signature", async () => {
    mocks.contract.mockResolvedValue(contractWithParties("SENT_FOR_SIGNING", null));
    mocks.signingSource.mockResolvedValue({ versionId: "v1", versionNumber: 1, documentHash: "hash", assets: [], canSign: true });
    mocks.signingEvidence.mockRejectedValue(new Error("Optional evidence unavailable"));
    const html = renderToStaticMarkup(await ContractDetailPage({ params: Promise.resolve({ id: "contract" }) }));
    expect(html).toContain("Skicka signeringskod");
    expect(mocks.signingSource).toHaveBeenCalledOnce();
    expect(mocks.signingEvidence).not.toHaveBeenCalled();
  });
  it("gives a resident without a current rental usable contact and history paths", async () => {
    mocks.rentalUnits.mockResolvedValue([]);
    const html = renderToStaticMarkup(await NewMaintenancePage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("Inget aktivt hyresobjekt hittades");
    expect(html).toContain('href="/kontakt"');
    expect(html).toContain('href="/mina-sidor/felanmalan"');
    expect(html).toContain("Använd jouruppgifterna för din fastighet");
    expect(html).not.toContain('name="locationId"');
  });
  it("offers individual and selected downloads for provider PDFs with no stored URL", async () => {
    const invoice = { id: "provider-invoice", invoiceNumber: "1000", isCreditNote: false, status: "SENT",
      invoiceDate: "2026-11-01", dueDate: "2026-12-01", totalAmount: 500, paidAmount: 0, currency: "SEK", pdfUrl: null,
      statusHistory: [], paymentAllocations: [], lines: [], creditNotes: [] };
    mocks.invoice.mockResolvedValue(invoice);
    mocks.invoiceHistory.mockResolvedValue({ items: [invoice], total: 1 });
    mocks.invoicePdfs.mockResolvedValue(new Set([invoice.id]));
    const detail = renderToStaticMarkup(await InvoicePage({ params: Promise.resolve({ id: invoice.id }) }));
    expect(detail).toContain('/api/auth/invoices/provider-invoice/pdf');
    expect(detail).not.toContain("Ingen PDF finns tillgänglig");
    const list = renderToStaticMarkup(await InvoiceHistoryPage({ searchParams: Promise.resolve({}) }));
    expect(list).toContain('aria-label="Välj faktura 1000"');
    expect(list).not.toContain("PDF saknas");
    const source = { id: invoice.id, pdfUrl: null, isCreditNote: false };
    expect(mocks.invoicePdfs.mock.calls).toEqual([["org", [source]], ["org", [source]]]);
  });
  it("includes a payment correction in the summary and compares actual instants", async () => {
    mocks.invoice.mockResolvedValue({
      id: "invoice", invoiceNumber: "1000", isCreditNote: false, status: "PARTIALLY_PAID",
      invoiceDate: "2026-11-01", dueDate: "2026-12-01", totalAmount: 1200, paidAmount: 1000, currency: "SEK",
      statusHistory: [{ createdAt: "2026-12-01T00:45:00+02:00" }], lines: [], creditNotes: [],
      paymentAllocations: [{ id: "allocation", createdAt: "2026-11-15T10:00:00", correctedAt: "2026-12-01T00:15:00",
        amount: 1000, payment: { paidAt: "2026-11-15T09:00:00Z", currency: "SEK" } }],
    });
    const html = renderToStaticMarkup(await InvoicePage({ params: Promise.resolve({ id: "invoice" }) }));
    expect(html).toMatch(/Senaste betalningsuppgift: [^<]*1 december 2026[^<]*01:15/);
    expect(html).toMatch(/Korrigeringen registrerades [^<]*1 december 2026[^<]*01:15/);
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
    expect(mocks.inbox).toHaveBeenCalledWith("notification", 1, true, expect.objectContaining({ search: "", importantOnly: false }));
    expect(html).toContain("Oläst");
    expect(html).toContain("/mina-sidor/meddelanden/notice?typ=notiser&amp;olasta=1&amp;sida=1");
    expect(html).toContain("typ=notiser&amp;olasta=1&amp;sida=2");
    expect(html).not.toContain("Markerar som läst");
  });
  it("renders a UTC database message instant on the correct Swedish day even without a supplied zone", async () => {
    mocks.inbox.mockResolvedValue({ items: [{ id: "midnight", title: "Information", body: "Läs här", readAt: null, createdAt: "2026-11-28T23:30:00" }], total: 1 });
    const html = renderToStaticMarkup(await MessagesPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain('dateTime="2026-11-28T23:30:00.000Z"');
    expect(html).toContain("29 november 2026");
    expect(html).toContain("00:30");
  });
  it.each([
    { status: "SENT", copy: true },
    { status: "PARTIALLY_PAID", copy: true },
    { status: "CANCELLED", copy: false },
    { status: "CREDITED", copy: false },
  ])("offers a payment amount copy only for payable invoices ($status)", async ({ status, copy }) => {
    mocks.invoice.mockResolvedValue({ id: "invoice", invoiceNumber: "2026-1", status, totalAmount: "1200.50", paidAmount: "200", currency: "SEK", vatAmount: 0,
      invoiceDate: "2026-11-01", dueDate: "2026-12-01", contract: null, lines: [], paymentAllocations: [], creditNotes: [], statusHistory: [], pdfUrl: null });
    const html = renderToStaticMarkup(await InvoicePage({ params: Promise.resolve({ id: "invoice" }) }));
    expect(html.includes("Kopiera Återstående belopp i SEK")).toBe(copy);
    expect(html).toContain("Ingen PDF finns tillgänglig");
  });
});

it("FAD-029: document timestamps at Stockholm midnight display the correct date and links stay scoped",async()=>{mocks.documents.mockResolvedValue({items:[{id:"fixture",title:"Dokument",type:"OTHER",hasFile:true,createdAt:"2026-11-30T23:30:00",version:1}],total:1});const html=renderToStaticMarkup(await DocumentsPage({searchParams:Promise.resolve({})}));expect(html).toContain("2026-12-01");expect(html).toContain("/mina-sidor/dokument/fixture/fil?ladda-ner=1");});

it("FAD-179: an authoritative signing evidence link survives an empty document list after activation",async()=>{mocks.contract.mockResolvedValue({id:"contract",contractNumber:"Test",status:"ACTIVE",type:"COMMERCIAL",rent:5000,startDate:"2026-11-01",endDate:null,noticePeriodMonths:3,isCurrentTenancy:false,unit:{address:"Testvägen",city:"Motala",property:{name:"Test"}},parties:[{id:"party",personId:"person",role:"TENANT",signedAt:"2026-11-01T12:00:00Z",person:{firstName:"Test",lastName:"Person"}}],documents:[],terminations:[]});mocks.signingSource.mockResolvedValue({versionId:"version",versionNumber:1,assets:[],canSign:false});mocks.signingEvidence.mockResolvedValue({id:"evidence"});const html=renderToStaticMarkup(await ContractDetailPage({params:Promise.resolve({id:"contract"})}));expect(html).toContain("Ladda ner signeringsbevis");expect(html).toContain("/mina-sidor/avtal/contract/signeringsbevis/version");});
