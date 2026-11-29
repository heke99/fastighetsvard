import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MaintenanceStatusBadge } from "@/components/StatusBadges";
import { getMaintenanceStatusLabel, isMaintenanceStatus } from "@/lib/status-labels";
import { sendMaintenanceStatusEmail, type MaintenanceEmailInput } from "@/lib/email";
import AdminPersonDetailPage from "@/app/admin/hyresgaster/[id]/page";
import MyMaintenancePage from "@/app/(portal)/mina-sidor/felanmalan/page";
import MaintenanceDetailPage from "@/app/(portal)/mina-sidor/felanmalan/[id]/page";

const { personDetail, maintenanceList, maintenanceDetail } = vi.hoisted(() => ({
  personDetail: vi.fn(), maintenanceList: vi.fn(), maintenanceDetail: vi.fn(),
}));
vi.mock("@/lib/repositories/admin-records", () => ({ getAdminPersonDetail: personDetail }));
vi.mock("@/lib/repositories/portal-records", () => ({
  listMyMaintenanceHistoryPage: maintenanceList, getMyMaintenanceRequest: maintenanceDetail,
}));
vi.mock("@/lib/repositories/public-catalog", () => ({ getCurrentActiveTenancy: async () => null }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => ({ personId: "resident", organizationId: "organization", permissions: ["persons:read", "maintenance:read"] }) }));
vi.mock("@/lib/repositories/notes", async importOriginal => ({ ...(await importOriginal<typeof import("@/lib/repositories/notes")>()), listNotesPage: async () => ({ items: [], total: 0 }) }));
vi.mock("@/components/admin/NotesPanel", () => ({ NotesPanel: () => null }));
vi.mock("@/app/(portal)/mina-sidor/felanmalan/[id]/ReplyForm", () => ({ ReplyForm: () => null }));
vi.mock("@/app/(portal)/mina-sidor/felanmalan/[id]/AttachmentForm", () => ({ AttachmentForm: () => null }));
vi.mock("@/lib/branding", () => ({ getBranding: () => ({
  appUrl: "https://example.test", legalDisplayName: "Testorganisation", supportEmail: "support@example.test",
}) }));

const fetchMock = vi.fn<typeof fetch>();
const request = {
  id: "request", requestNumber: 17, title: "Testärende", description: "Beskrivning", category: "VVS",
  status: "WAITING_TENANT" as const, createdAt: "2026-11-28T10:00:00Z",
  attachments: [], comments: [],
  statusHistory: [{ id: "event", toStatus: "WAITING_TENANT", createdAt: "2026-11-28T10:00:00Z", comment: null }],
};
const emailInput: MaintenanceEmailInput = {
  requestId: request.id, requestNumber: String(request.requestNumber), title: request.title,
  description: request.description, category: request.category, isEmergency: false, status: request.status,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("React", React);
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("RESEND_API_KEY", "test");
  fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
  personDetail.mockResolvedValue({ person: { firstName: "Test", lastName: "Person" }, roles: [], references: [], openInvoices: [], maintenance: { total: 1, items: [request] } });
  maintenanceList.mockResolvedValue({ total: 1, items: [request] });
  maintenanceDetail.mockResolvedValue(request);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("maintenance status perspective", () => {
  it("does not address staff as the waiting tenant on the actual person page", async () => {
    const html = renderToStaticMarkup(await AdminPersonDetailPage({ params: Promise.resolve({ id: "resident" }), searchParams: Promise.resolve({}) }));
    expect(html).toContain("Väntar på hyresgäst");
    expect(html).not.toContain("Väntar på dig");
  });

  it("keeps the resident's direct wording in the actual list", async () => {
    const html = renderToStaticMarkup(await MyMaintenancePage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("Väntar på dig");
    expect(html).not.toContain("Väntar på hyresgäst");
  });

  it("keeps the resident's direct wording in both current status and history", async () => {
    const html = renderToStaticMarkup(await MaintenanceDetailPage({ params: Promise.resolve({ id: "request" }) }));
    expect(html.match(/Väntar på dig/g)).toHaveLength(2);
    expect(html).not.toContain("Väntar på hyresgäst");
  });

  it.each(["staff", "tenant"] as const)("identifies the contractor as the waiting party for %s", audience => {
    const html = renderToStaticMarkup(<MaintenanceStatusBadge status="WAITING_CONTRACTOR" audience={audience} />);
    expect(html).toContain("Väntar på entreprenör");
    expect(html).not.toContain("Väntar på dig");
  });

  it("uses the same resident status wording in mail subject, text and HTML", async () => {
    await sendMaintenanceStatusEmail("resident@example.test", emailInput);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    const payload = JSON.parse(String(options?.body));
    expect(payload.subject).toBe("Felanmälan #17 har status Väntar på dig");
    expect(payload.text).toContain(getMaintenanceStatusLabel("WAITING_TENANT", "tenant"));
    expect(payload.html).toContain("<strong>Väntar på dig</strong>");
    expect(JSON.stringify(payload)).not.toContain("Väntar på hyresgäst");
  });

  it.each([[undefined, "Uppdaterad"], ["FUTURE_STATUS", "FUTURE_STATUS"]])("preserves existing mail fallback for %s", async (status, expected) => {
    await sendMaintenanceStatusEmail("resident@example.test", { ...emailInput, status });
    const payload = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(payload.subject).toBe(`Felanmälan #17 har status ${expected}`);
  });

  it("recognizes canonical states without treating object prototype names as states", () => {
    expect(isMaintenanceStatus("WAITING_TENANT")).toBe(true);
    expect(isMaintenanceStatus("constructor")).toBe(false);
    expect(isMaintenanceStatus("toString")).toBe(false);
    expect(isMaintenanceStatus(null)).toBe(false);
  });
});
