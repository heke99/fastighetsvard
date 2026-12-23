import { renderPortal } from "./render-portal";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PortalOverviewPage from "@/app/(portal)/mina-sidor/page";
import MyContractsPage from "@/app/(portal)/mina-sidor/avtal/page";

const mocks = vi.hoisted(() => ({
  contracts: vi.fn(),
  source: vi.fn(),
  invoices: vi.fn(),
  requests: vi.fn(),
  counts: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => ({ personId: "person", person: { firstName: "Test" } }) }));
vi.mock("@/lib/repositories/public-catalog", () => ({ getCurrentActiveTenancy: async () => null }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({ rpc: mocks.source }) }));
vi.mock("@/lib/repositories/portal-records", () => ({
  listMyContracts: mocks.contracts,
  listMyApplications: async () => [], listMyUpcomingViewings: async () => [],
  getMyPortalSummary: async () => ({
    ...await mocks.counts(),
    unpaidInvoices: await mocks.invoices(),
    activeRequests: await mocks.requests(),
  }),
}));
vi.mock("@/lib/repositories/portal-inbox", () => ({ getMyInboxUnreadCounts: async () => ({ messages: 0, notifications: 0 }), listMyInboxPage: async () => ({ items: [], total: 0 }) }));
vi.mock("@/lib/branding", () => ({ getBranding: () => ({ supportEmail: "support@example.test" }) }));
vi.mock("@/components/EmergencyContact", () => ({ EmergencyContact: () => null }));
vi.mock("@/components/ListingCard", () => ({ formatSek: (n: number) => String(n) }));

beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.resetAllMocks();
  mocks.contracts.mockResolvedValue([]);
  mocks.source.mockResolvedValue(null);
  mocks.invoices.mockResolvedValue([]);
  mocks.requests.mockResolvedValue([]);
  mocks.counts.mockResolvedValue({ unpaidInvoiceCount: 0, activeRequestCount: 0, activeApplicationCount: 0, unreadMessages: 0, notifications: [], favoritesCount: 0, savedSearchesCount: 0 });
});
afterEach(() => vi.unstubAllGlobals());

describe("portal historical and signing actions", () => {
  it("FAD-161: a former tenant can reach their last unpaid invoice and existing requests without a current tenancy", async () => {
    mocks.invoices.mockResolvedValue([{ id: "last", invoiceNumber: "I-1", totalAmount: 1200, paidAmount: 200, currency: "SEK", dueDate: "2026-12-01" }]);
    mocks.requests.mockResolvedValue([{id:"old-request",requestNumber:"F-1",title:"Tidigare ärende",status:"IN_PROGRESS"}]);
    mocks.counts.mockResolvedValue({ unpaidInvoiceCount: 1, activeRequestCount: 1, activeApplicationCount: 0, unreadMessages: 0, notifications: [], favoritesCount: 0, savedSearchesCount: 0 });
    const html = await renderPortal(await PortalOverviewPage());
    expect(html).toContain("Obetald faktura");
    expect(html).toContain('href="/mina-sidor/fakturor/last"');
    expect(html).toContain("Pågående felanmälningar");
    expect(html).toContain('href="/mina-sidor/felanmalan/old-request"');
    expect(html).not.toContain('href="/mina-sidor/boende"');
    expect(html).not.toContain('href="/mina-sidor/felanmalan/ny"');
  });
  it("FAD-168: only an authoritative signable source exposes the sign action", async () => {
    mocks.contracts.mockResolvedValue(["ready","unavailable","missing"].map(id=>({
      id, contractNumber:id, status:"SENT_FOR_SIGNING", unit:{address:"Testvägen"}, rent:1000, startDate:"2026-12-01",
      parties:[{personId:"person",signedAt:null,requiredSignature:true}]
    })));
    mocks.source.mockResolvedValue({ data: [
      { contractId: "unavailable", canSign: false }, { contractId: "ready", canSign: true },
    ], error: null });
    const html = renderToStaticMarkup(await MyContractsPage());
    expect(mocks.source).toHaveBeenCalledExactlyOnceWith("current_contract_signing_statuses", {
      p_contract_ids: ["ready", "unavailable", "missing"],
    });
    expect(html).toContain('href="/mina-sidor/avtal/unavailable#signera"');
    expect(html).not.toContain('href="/mina-sidor/avtal/missing#signera"');
    expect(html).toMatch(/href="\/mina-sidor\/avtal\/ready#signera"[^>]*>Signera<\/a>/);
    expect(html).not.toMatch(/href="\/mina-sidor\/avtal\/(missing|unavailable)#signera"[^>]*>Signera<\/a>/);
    expect(html).toContain("Vi väntar på att uthyraren ska lägga till avtalsdokumentet.");
    expect(html).toContain("Signering är inte tillgänglig.");
  });
});

it("FAD-173: overview loads one contract catalog and looks up signing source only for an unsigned required party",async()=>{mocks.contracts.mockResolvedValue([{id:"signed",status:"PARTIALLY_SIGNED",parties:[{personId:"person",signedAt:"2026-11-30T12:00:00Z",requiredSignature:true}]},{id:"pending",status:"SENT_FOR_SIGNING",contractNumber:"TEST",unit:{address:"Testvägen",city:"Motala"},parties:[{personId:"person",signedAt:null,requiredSignature:true}]}]);mocks.source.mockResolvedValue({data:[{contractId:"pending",canSign:true}],error:null});const html=await renderPortal(await PortalOverviewPage());expect(mocks.contracts).toHaveBeenCalledOnce();expect(mocks.contracts).toHaveBeenCalledWith({statuses:["ACTIVE","SENT_FOR_SIGNING","PARTIALLY_SIGNED"]});expect(mocks.source).toHaveBeenCalledExactlyOnceWith("current_contract_signing_statuses",{p_contract_ids:["pending"]});expect(html).toContain("Avtal att signera");});

it("FAD-124: the preview distinguishes bounded rows from exact totals",async()=>{mocks.invoices.mockResolvedValue([{id:"first",invoiceNumber:"I-1",totalAmount:1200,paidAmount:200,currency:"SEK",dueDate:"2026-12-01"}]);mocks.requests.mockResolvedValue([{id:"request",requestNumber:"F-1",title:"Test",status:"IN_PROGRESS"}]);mocks.counts.mockResolvedValue({unpaidInvoiceCount:7,activeRequestCount:8,activeApplicationCount:9,unreadMessages:0,notifications:[],favoritesCount:0,savedSearchesCount:0});const html=await renderPortal(await PortalOverviewPage());expect(html).toContain("Visar 1 av 7 obetalda fakturor");expect(html).toContain("Visar 1 av 8 aktiva ärenden");expect(html).toContain("9 st");});
