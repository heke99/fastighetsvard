import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const mocks = vi.hoisted(() => ({ user: vi.fn(), update: vi.fn(), bookings: vi.fn(), from: vi.fn(), adminFrom: vi.fn(),
  rpc: vi.fn(), archive: vi.fn(), fetchPdf: vi.fn(), providers: vi.fn(), connection: vi.fn(), revalidate: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: mocks.adminFrom }) }));
vi.mock("@/lib/integrations/provider", () => ({ listInvoicePdfProviders: mocks.providers }));
vi.mock("@/lib/integrations/sync", () => ({ getProviderForConnection: mocks.connection }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/lib/repositories/portal-records", () => ({ updateMySavedSearch: mocks.update, listMyViewingBookingDetails: mocks.bookings, createMySavedSearch: vi.fn(), deleteMySavedSearch: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({ from: mocks.from, rpc: mocks.rpc }) }));
vi.mock("@/lib/invoice-download", () => ({ createInvoiceArchive: mocks.archive, downloadInvoicePdf: mocks.fetchPdf, INVOICE_DOWNLOAD_LIMIT: 10, INVOICE_ARCHIVE_MAX_BYTES: 4 * 1024 * 1024, INVOICE_SINGLE_MAX_BYTES: 50 * 1024 * 1024 }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
import { PATCH } from "@/app/api/auth/saved-searches/route";
import { GET as calendar } from "@/app/api/auth/viewings/[id]/calendar/route";
import { GET as singlePdf } from "@/app/api/auth/invoices/[id]/pdf/route";
import { POST as download } from "@/app/api/auth/invoices/download/route";
import { listAvailableOwnedInvoicePdfIds } from "@/lib/repositories/invoice-files";
import { updateNotificationPreference } from "@/app/(portal)/mina-sidor/profil/notifications-actions";

const actor = { id: "user", personId: "person", organizationId: "org" };
const request = (url: string, body: unknown, method = "POST") => new NextRequest(`https://example.invalid${url}`, { method, body: JSON.stringify(body) });
beforeEach(() => { vi.resetAllMocks(); mocks.user.mockResolvedValue(actor); mocks.providers.mockReturnValue([]); });

describe("saved search PATCH", () => {
  const body = { id: "search-id", expectedUpdatedAt: "2026-01-01T12:00:00Z", name: " Nytt namn ", criteria: { city: " Vadstena ", basePath: "/lokaler", student: "1", page: "3" } };
  it("derives ownership from the session and normalizes relevant filters", async () => {
    mocks.update.mockResolvedValue({ data: { id: "next-id", updatedAt: "2026-11-28T12:00:00Z" } });
    const response = await PATCH(request("/api/auth/saved-searches", { ...body, personId: "forged", organizationId: "other" }, "PATCH"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.update).toHaveBeenCalledWith({ id: "search-id", expectedUpdatedAt: body.expectedUpdatedAt, name: "Nytt namn", personId: "person", organizationId: "org", criteria: { basePath: "/lokaler", city: "Vadstena" } });
  });
  it("rejects whitespace-only names and expired sessions before mutation", async () => {
    expect((await PATCH(request("/api/auth/saved-searches", { ...body, name: "   " }, "PATCH"))).status).toBe(422);
    mocks.user.mockResolvedValue(null);
    expect((await PATCH(request("/api/auth/saved-searches", body, "PATCH"))).status).toBe(401);
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("returns a canonical conflict rather than a success receipt", async () => {
    mocks.update.mockResolvedValue({ error: "Sökningen har ändrats.", status: 409 });
    const response = await PATCH(request("/api/auth/saved-searches", body, "PATCH"));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { message: "Sökningen har ändrats." } });
  });
});

describe("private viewing export", () => {
  const get = (id: string) => calendar(new Request("https://example.invalid/calendar"), { params: Promise.resolve({ id }) });
  it("requires a session and an exact authorized booking", async () => {
    mocks.user.mockResolvedValue(null);
    expect((await get("booking")).status).toBe(401);
    expect(mocks.bookings).not.toHaveBeenCalled();
    mocks.user.mockResolvedValue(actor); mocks.bookings.mockResolvedValue([]);
    expect((await get("foreign-booking")).status).toBe(404);
    expect(mocks.bookings).toHaveBeenCalledWith({ bookingId: "foreign-booking" });
  });
  it("downloads a tentative waitlist event without leaking an internal note", async () => {
    mocks.bookings.mockResolvedValue([{ id: "booking", listingTitle: "Bostad", startsAt: "2099-01-01T10:00:00", endsAt: "2099-01-01T11:00:00", location: "Porten", address: "Testgatan 1", city: "Teststad", status: "WAITLISTED", notes: "INTERNAL_SECRET" }]);
    const response = await get("booking"), body = await response.text();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-type")).toContain("text/calendar");
    expect(body).toContain("STATUS:TENTATIVE"); expect(body).toContain("Porten"); expect(body).not.toContain("INTERNAL_SECRET");
  });
});

describe("owned invoice archive boundary", () => {
  function rows(data: unknown[]) { const q = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockResolvedValue({ data, error: null }) }; mocks.from.mockReturnValue(q); return q; }
  it("rejects duplicate selections and anonymous requests before any read", async () => {
    expect((await download(request("/api/auth/invoices/download", { ids: ["invoice", "invoice"] }))).status).toBe(422);
    mocks.user.mockResolvedValue(null);
    expect((await download(request("/api/auth/invoices/download", { ids: ["invoice"] }))).status).toBe(401);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("requires every selected invoice to be owned and downloadable before fetching PDFs", async () => {
    const q = rows([{ id: "own", invoiceNumber: "1", pdfUrl: "https://files.example.invalid/own.pdf" }]);
    expect((await download(request("/api/auth/invoices/download", { ids: ["own", "foreign"] }))).status).toBe(404);
    expect(q.eq.mock.calls).toEqual([["organizationId", "org"], ["personId", "person"]]);
    expect(mocks.archive).not.toHaveBeenCalled();
    rows([{ id: "own", invoiceNumber: "1", pdfUrl: null }]);
    mocks.archive.mockImplementation(async (invoices, load) => load("", invoices[0]));
    const missing = await download(request("/api/auth/invoices/download", { ids: ["own"] }));
    expect(missing.status).toBe(404);
    expect((await missing.json()).error.message).toBe("Faktura 1 saknar PDF.");
    expect(mocks.fetchPdf).not.toHaveBeenCalled();
  });
  it("uses stored URLs only and returns a private attachment", async () => {
    rows([{ id: "own", invoiceNumber: "1", pdfUrl: "https://files.example.invalid/own.pdf" }]);
    mocks.archive.mockResolvedValue(Buffer.from("archive-bytes"));
    const response = await download(request("/api/auth/invoices/download", { ids: ["own"], pdfUrl: "http://127.0.0.1/private" }));
    expect(response.status).toBe(200);
    expect(mocks.archive).toHaveBeenCalledWith([{ id: "own", invoiceNumber: "1", pdfUrl: "https://files.example.invalid/own.pdf" }], expect.any(Function));
    expect(response.headers.get("content-disposition")).toContain('filename="fakturor.zip"');
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
  function providerRows(data: unknown[]) {
    return {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      then: (resolve: (result: { data: unknown[]; error: null; count: number }) => void) =>
        resolve({ data, error: null, count: data.length }),
    };
  }
  it.each([[false, "invoice"], [true, "credit_note"]])("uses the owned provider PDF without a stored URL for credit note=%s", async (isCreditNote, entityType) => {
    const source = rows([{ id: "own", invoiceNumber: "1", isCreditNote, pdfUrl: null }]);
    const refs = providerRows([{ invoiceId: "own", entityType, externalSystem: "fixture-provider", externalId: "provider-id" }]);
    const connections = providerRows([{ id: "connection", provider: "fixture-provider" }]);
    mocks.providers.mockReturnValue(["fixture-provider"]);
    mocks.adminFrom.mockReturnValueOnce(refs).mockReturnValueOnce(connections);
    const fetchInvoicePdf = vi.fn().mockResolvedValue(Buffer.from("%PDF-1.7 current"));
    mocks.connection.mockResolvedValue({ provider: { fetchInvoicePdf } });
    const response = await singlePdf(new Request("https://example.invalid/pdf"), { params: Promise.resolve({ id: "own" }) });
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("current");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(source.eq.mock.calls).toEqual([["organizationId", "org"], ["personId", "person"]]);
    expect(refs.in).toHaveBeenCalledWith("entityType", ["invoice", "credit_note"]);
    expect(fetchInvoicePdf).toHaveBeenCalledExactlyOnceWith("provider-id");
    expect(mocks.fetchPdf).not.toHaveBeenCalled();
  });
  it("streams an owned provider PDF above the archive limit in chunks but rejects it for ZIP", async () => {
    rows([{ id: "own", invoiceNumber: "LARGE-1", isCreditNote: false, pdfUrl: null }]);
    const refs = providerRows([{ invoiceId: "own", entityType: "invoice", externalSystem: "fixture-provider", externalId: "provider-id" }]);
    const connections = providerRows([{ id: "connection", provider: "fixture-provider" }]);
    mocks.providers.mockReturnValue(["fixture-provider"]);
    mocks.adminFrom.mockImplementation(table => table === "ExternalReference" ? refs : connections);
    const document = Buffer.alloc(5 * 1024 * 1024, 0x2e);
    document.write("%PDF-1.7");
    mocks.connection.mockResolvedValue({ provider: { fetchInvoicePdf: vi.fn().mockResolvedValue(document) } });

    const response = await singlePdf(new Request("https://example.invalid/pdf"), { params: Promise.resolve({ id: "own" }) });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const reader = response.body!.getReader();
    const chunks: Buffer[] = [];
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      chunks.push(Buffer.from(part.value));
    }
    expect(chunks.length).toBeGreaterThan(1);
    expect(Buffer.concat(chunks).equals(document)).toBe(true);

    mocks.archive.mockImplementation(async (invoices, load) => load("", invoices[0]));
    const archived = await download(request("/api/auth/invoices/download", { ids: ["own"] }));
    expect(archived.status).toBe(413);
    expect(archived.headers.get("content-disposition")).toBeNull();
    expect((await archived.json()).error.message).toContain("PDF för faktura LARGE-1");
  });
  it("passes the single-file bound to the pinned source and reports an oversized individual PDF", async () => {
    const storedUrl = "https://files.example.invalid/own.pdf";
    rows([{ id: "own", invoiceNumber: "LARGE-2", isCreditNote: false, pdfUrl: storedUrl }]);
    mocks.fetchPdf.mockRejectedValue(new Error("invoice_pdf_too_large"));
    const response = await singlePdf(new Request("https://example.invalid/pdf"), { params: Promise.resolve({ id: "own" }) });
    expect(mocks.fetchPdf).toHaveBeenCalledExactlyOnceWith(storedUrl, 50 * 1024 * 1024);
    expect(response.status).toBe(413);
    expect((await response.json()).error.message).toContain("PDF för faktura LARGE-2");
  });
  it("derives page availability in two scoped batched queries without calling providers", async () => {
    const refs = providerRows([
      { invoiceId: "invoice", entityType: "invoice", externalSystem: "fixture-provider", externalId: "provider-a" },
      { invoiceId: "credit", entityType: "credit_note", externalSystem: "fixture-provider", externalId: "provider-b" },
      { invoiceId: "missing", entityType: "invoice", externalSystem: "another", externalId: "inactive-id" },
      { invoiceId: "wrong-type", entityType: "invoice", externalSystem: "fixture-provider", externalId: "wrong-kind" },
    ]);
    const connections = providerRows([{ id: "connection", provider: "fixture-provider" }]);
    mocks.providers.mockReturnValue(["fixture-provider", "another"]);
    mocks.adminFrom.mockReturnValueOnce(refs).mockReturnValueOnce(connections);
    expect(await listAvailableOwnedInvoicePdfIds("org", [
      { id: "stored", pdfUrl: "https://example.test/old.pdf", isCreditNote: false },
      { id: "invoice", pdfUrl: null, isCreditNote: false },
      { id: "credit", pdfUrl: null, isCreditNote: true },
      { id: "missing", pdfUrl: null, isCreditNote: false },
      { id: "wrong-type", pdfUrl: null, isCreditNote: true },
    ])).toEqual(new Set(["stored", "invoice", "credit"]));
    expect(mocks.adminFrom.mock.calls).toEqual([["ExternalReference"], ["IntegrationConnection"]]);
    expect(refs.eq).toHaveBeenCalledExactlyOnceWith("organizationId", "org");
    expect(refs.in).toHaveBeenCalledWith("invoiceId", ["invoice", "credit", "missing", "wrong-type"]);
    expect(connections.eq.mock.calls).toEqual([["organizationId", "org"], ["isActive", true]]);
    expect(mocks.connection).not.toHaveBeenCalled();
  });
  it("returns an actionable all-or-nothing error when a PDF or size guard fails", async () => {
    rows([{ id: "own", invoiceNumber: "1", pdfUrl: "https://files.example.invalid/own.pdf" }]);
    mocks.archive.mockRejectedValue(new Error("invoice_archive_too_large"));
    const response = await download(request("/api/auth/invoices/download", { ids: ["own"] }));
    expect(response.status).toBe(502);
    expect((await response.json()).error.message).toContain("Välj färre fakturor");
  });
});

describe("optional in-app preference", () => {
  const form = (value: string) => { const result = new FormData(); result.set("expectedEnabled", "true"); result.set("optionalNotificationsEnabled", value); result.set("personId", "forged"); return result; };
  it("accepts only an explicit boolean and uses actor-derived canonical RPC", async () => {
    expect(await updateNotificationPreference({ status: "idle" }, form("yes"))).toMatchObject({ status: "error" });
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.rpc.mockResolvedValue({ data: false, error: null });
    expect(await updateNotificationPreference({ status: "idle" }, form("false"))).toMatchObject({ status: "success" });
    expect(mocks.rpc).toHaveBeenCalledWith("set_my_optional_notifications", { p_enabled: false, p_expected: true });
    expect(mocks.revalidate).toHaveBeenCalledWith("/mina-sidor/profil");
  });
});
