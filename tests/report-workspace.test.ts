import { afterEach, beforeEach, expect, it, vi } from "vitest";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import AdminReportsPage from "@/app/admin/rapporter/page";
vi.mock("@/app/admin/rapporter/ReportPropertyPicker",()=>({ReportPropertyPicker:()=>null}));
afterEach(()=>vi.unstubAllGlobals());
const mocks = vi.hoisted(() => ({ user: vi.fn(), snapshot: vi.fn(), units: vi.fn(), periods: vi.fn(), audit: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/lib/repositories/report-workspace", () => ({ getReportWorkspace: mocks.snapshot }));
vi.mock("@/lib/repositories/admin-report-export", () => ({ listAdminUnitReportRows: mocks.units, listAdminInvoiceReportPeriods: mocks.periods }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
import { RENTAL_OCCUPANCY_DEFINITION } from "@/lib/rental-occupancy";
import { RentalOccupancy } from "@/components/admin/RentalOccupancy";
import { buildReportMeasures, parseReportFilters, reportDay, reportQuery, reportStatusLabel, shiftReportDay, type ReportGroup, type ReportSnapshot } from "@/lib/report-workspace";
import { GET } from "@/app/admin/rapporter/export/route";

const group = (changes: Partial<ReportGroup>): ReportGroup => ({ period: "current", kind: "applications", status: "SUBMITTED", currency: null, count: 1, amount: 0, paid: 0, ordinary_count: 1, overdue_count: 0, overdue_balance: 0, ...changes });
const snapshot: ReportSnapshot = { from: "2026-03-29", to: "2026-03-29", previousFrom: "2026-03-28", previousTo: "2026-03-28", days: 1, asOf: "2026-03-30T12:00:00Z", occupancyReferenceDay: "2026-03-30", property: { id: "property", name: "Testfastighet" }, total: 0, rows: [], groups: [
  group({ period: "snapshot", kind: "units", status: "RENTED", count: 3, currency: "SEK" }), group({ period: "snapshot", kind: "units", status: "PUBLISHED", count: 1, currency: "SEK" }),
  group({ period: "snapshot", kind: "occupancy", status: "OCCUPIED", count: 2, currency: "SEK" }),
  group({ period: "snapshot", kind: "occupancy", status: "AVAILABLE", count: 1, currency: "SEK" }),
  group({ period: "snapshot", kind: "occupancy", status: "VACANT", count: 1, currency: "SEK" }),
  group({ count: 2 }), group({ period: "previous", count: 1 }),
  group({ kind: "invoices", status: "SENT", currency: "SEK", count: 1, amount: 1000, paid: 200, overdue_count: 1, overdue_balance: 800 }),
  group({ kind: "invoices", status: "CREDITED", currency: "SEK", count: 1, ordinary_count: 0, amount: -200, paid: -50 }),
  group({ kind: "invoices", status: "SENT", currency: "EUR", count: 1, amount: 500, paid: 100 }),
] };
beforeEach(() => { vi.clearAllMocks(); mocks.user.mockResolvedValue({ id: "actor", organizationId: "org", permissions: ["reports:read", "reports:export"] }); mocks.snapshot.mockResolvedValue(snapshot); mocks.audit.mockResolvedValue(undefined); });

it("uses Swedish calendar dates and rejects reversed/impossible or unbounded intervals", () => {
  expect(reportDay(new Date("2026-03-28T23:30:00Z"))).toBe("2026-03-29");
  expect(shiftReportDay("2026-03-29", -1)).toBe("2026-03-28");
  expect(parseReportFilters({ fran: "2026-03-29", till: "2026-03-29" }).errors).toEqual([]);
  for (const params of [{ fran: "2026-02-30", till: "2026-03-01" }, { fran: "2026-04-01", till: "2026-03-01" }, { fran: "1970-01-01", till: "2200-01-01" }, { matt: "secrets" }, { fastighet: "../other" }]) expect(parseReportFilters(params).errors.length).toBeGreaterThan(0);
});
it("retains all cohort filters in summary/detail/export links and separates current stock", () => {
  const { filters } = parseReportFilters({ fran: "2026-03-29", till: "2026-03-29", fastighet: "property", typ: "APARTMENT", matt: "invoices", status: "overdue", valuta: "SEK", period: "previous", jamfor: "ingen", sida: "3" });
  expect(reportQuery(filters)).toEqual({ fran: "2026-03-29", till: "2026-03-29", fastighet: "property", typ: "APARTMENT", matt: "invoices", status: "overdue", valuta: "SEK", period: "previous", jamfor: "ingen" });
  expect(parseReportFilters({ matt: "units", period: "previous" }).filters.period).toBe("snapshot");
  const measures = buildReportMeasures(snapshot);
  expect(measures.find(m => m.key === "units-rented-share")).toMatchObject({ current: 75, previous: null });
  expect(measures.find(m => m.metric === "applications" && m.label === "Totalt")).toMatchObject({ current: 2, previous: 1 });
});
it("keeps credits signed, ordinary invoice count separate and currencies unmixed", () => {
  const measures = buildReportMeasures(snapshot);
  expect(measures.find(m => m.currency === "SEK" && m.label === "Fakturerat efter krediter")).toMatchObject({ current: 800 });
  expect(measures.find(m => m.currency === "SEK" && m.label === "Inbetalt netto på dessa fakturor")).toMatchObject({ current: 150 });
  expect(measures.find(m => m.currency === "SEK" && m.label === "Antal ordinarie fakturor")).toMatchObject({ current: 1, status: "ordinary" });
  expect(measures.find(m => m.currency === "SEK" && m.label === "Förfallet saldo i dag")).toMatchObject({ current: 800, status: "overdue" });
  expect(measures.find(m => m.currency === "EUR" && m.label === "Fakturerat efter krediter")).toMatchObject({ current: 500 });
});
it("renders Swedish status labels without exposing internal fallback values", () => {
  expect(reportStatusLabel("units", "RENOVATING")).toBe("Renoveras");
  expect(reportStatusLabel("applications", "UNDER_REVIEW")).toBe("Under granskning");
  expect(reportStatusLabel("maintenance", "WAITING_TENANT")).toBe("Väntar på hyresgäst");
  expect(reportStatusLabel("invoices", "PARTIALLY_PAID")).toBe("Delbetald");
  expect(reportStatusLabel("work_orders", "UNKNOWN_INTERNAL_VALUE")).toBe("Okänd status");
});
it("requires export permission before obtaining any report or person data", async () => {
  mocks.user.mockResolvedValue({ organizationId: "org", permissions: ["reports:read"] });
  expect((await GET(new Request("https://app.example.invalid/admin/rapporter/export"))).status).toBe(403);
  expect(mocks.snapshot).not.toHaveBeenCalled(); expect(mocks.units).not.toHaveBeenCalled();
});
it("exports the same summary measures and selected interval, without silently paging", async () => {
  const response = await GET(new Request("https://app.example.invalid/admin/rapporter/export?fran=2026-03-29&till=2026-03-29&fastighet=property&typ=APARTMENT"));
  expect(response.status).toBe(200); expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(mocks.snapshot).toHaveBeenCalledWith(expect.objectContaining({ propertyId: "property", unitType: "APARTMENT", from: "2026-03-29", to: "2026-03-29" }), true);
  const csv = await response.text();
  expect(csv).toContain("Fakturerat efter krediter;800;SEK;2026-03-29;2026-03-29");
  expect(csv).toContain("Andel med status Uthyrd;75;%;Aktuellt bestånd");
  expect(mocks.units).not.toHaveBeenCalled(); expect(mocks.audit).toHaveBeenCalledTimes(1);
});
it("preserves the masked unit export while selecting exactly the canonical filtered rows", async () => {
  mocks.snapshot.mockResolvedValue({ ...snapshot, total: 1, rows: [{ kind: "units", id: "unit", unit_number: "1", unit_type: "APARTMENT", status: "RENTED", amount: 7500, property_name: "Testfastighet" }] });
  mocks.units.mockResolvedValue([{ id: "unit", address: "Testvägen", city: "Teststad", firstName: "Skyddad", lastName: "person", contractNumber: "AVTAL-1" }, { id: "outside-filter", firstName: "OUTSIDE-FILTER" }]);
  const response = await GET(new Request("https://app.example.invalid/admin/rapporter/export?fran=2026-03-29&till=2026-03-29&matt=units&fastighet=property"));
  const csv = await response.text();
  expect(csv).toContain("Uthyrd;7500;Skyddad person;AVTAL-1;Testfastighet");
  expect(csv).not.toContain("OUTSIDE-FILTER");
});
it.each(["units", "invoices"] as const)("returns a retriable HTTP error if selected %s enrichment changed", async metric => {
  mocks.snapshot.mockResolvedValue({ ...snapshot, total: 1, rows: [{ kind: metric, id: "deleted-during-export" }] });
  const enrichment = metric === "units" ? mocks.units : mocks.periods;
  enrichment.mockRejectedValueOnce(new Error("Urvalet har ändrats."));
  const response = await GET(new Request(`https://app.example.invalid/admin/rapporter/export?matt=${metric}`));
  expect(response.status).toBe(503);
  expect(response.headers.get("content-disposition")).toBeNull();
  expect(await response.json()).toEqual({ error: "Exporten kunde inte skapas. Försök igen." });
  expect(enrichment).toHaveBeenCalledWith("org", ["deleted-during-export"]);
  expect(mocks.audit).not.toHaveBeenCalled();
});

it("returns a Swedish recoverable error for invalid filters without reading a report", async () => {
  const response = await GET(new Request("https://app.example.invalid/admin/rapporter/export?fran=2026-03-30&till=2026-03-29"));
  expect(response.status).toBe(400); expect(await response.text()).toContain("Från-datum"); expect(mocks.snapshot).not.toHaveBeenCalled();
});

it("FAD-072: the rendered report hides the export link for read-only staff and exposes it for permitted staff",async()=>{vi.stubGlobal("React",React);const params={searchParams:Promise.resolve({fran:"2026-03-29",till:"2026-03-29"})};mocks.user.mockResolvedValue({id:"actor",organizationId:"org",permissions:["reports:read"]});expect(renderToStaticMarkup(await AdminReportsPage(params))).not.toContain("Exportera rapportöversikt CSV");mocks.user.mockResolvedValue({id:"actor",organizationId:"org",permissions:["reports:read","reports:export"]});expect(renderToStaticMarkup(await AdminReportsPage(params))).toContain("Exportera rapportöversikt CSV");});


it("FAD-220: separates current contractual occupancy from operational status, with one snapshot definition", async () => {
  vi.stubGlobal("React", React);
  const measures = buildReportMeasures(snapshot);
  expect(measures.find(m => m.key === "occupancy-share")).toMatchObject({ current: 50, previous: null, status: "OCCUPIED", metric: "occupancy" });
  expect(measures.find(m => m.key === "units-rented-share")).toMatchObject({ current: 75, previous: null });
  expect(measures.find(m => m.label === "Hyresbeståndets objekt")).toMatchObject({ current: 4, previous: null });
  expect(measures.find(m => m.label === "Tillgängliga utan aktuellt avtal")).toMatchObject({ current: 1, status: "AVAILABLE" });
  const report = renderToStaticMarkup(await AdminReportsPage({ searchParams: Promise.resolve({ fran: snapshot.from, till: snapshot.to }) }));
  const dashboard = renderToStaticMarkup(React.createElement(RentalOccupancy, { summary: { referenceDay: snapshot.occupancyReferenceDay, eligible: 4, occupied: 2, available: 1, vacant: 1, property: snapshot.property, unitType: null } }));
  for (const html of [report, dashboard]) {
    expect(html).toContain("50 %");
    expect(html).toContain("2026-03-30");
    expect(html).toContain(RENTAL_OCCUPANCY_DEFINITION);
    expect(html).toContain("matt=occupancy");
    expect(html).toContain("period=snapshot");
    expect(html).toContain("status=OCCUPIED");
  }
  expect(dashboard).toContain("fastighet=property");
  const response = await GET(new Request("https://app.example.invalid/admin/rapporter/export?fran=2026-03-29&till=2026-03-29"));
  const csv = await response.text();
  expect(csv).toContain("Aktuell avtalsbeläggning;Aktuell avtalsbeläggning;50;%");
  expect(csv).toContain("Andel med status Uthyrd;75;%");
  expect(csv).toContain("2026-03-30;Testfastighet;Alla objektstyper;");
  expect(csv).toContain(RENTAL_OCCUPANCY_DEFINITION);
});

it("FAD-220: occupancy drill-through and complete export retain the property/category snapshot", async () => {
  const { filters, errors } = parseReportFilters({ matt: "occupancy", status: "AVAILABLE", period: "previous", fastighet: "property", typ: "APARTMENT", fran: "2020-01-01", till: "2020-01-02" });
  expect(errors).toEqual([]);
  expect(filters.period).toBe("snapshot");
  expect(reportQuery(filters)).toMatchObject({ matt: "occupancy", status: "AVAILABLE", period: "snapshot", fastighet: "property", typ: "APARTMENT" });
  mocks.snapshot.mockResolvedValue({ ...snapshot, total: 1, rows: [{ kind: "occupancy", id: "unit", number: "1", unit_number: "1", unit_type: "APARTMENT", status: "AVAILABLE", day: "2026-03-30", amount: 7500, paid: 0, currency: "SEK", credit: false, overdue_balance: 0, property_name: "Testfastighet" }] });
  const response = await GET(new Request(`https://app.example.invalid/admin/rapporter/export?${new URLSearchParams(reportQuery(filters))}`));
  expect(response.status).toBe(200);
  expect(mocks.snapshot).toHaveBeenCalledWith(expect.objectContaining({ metric: "occupancy", status: "AVAILABLE", period: "snapshot", propertyId: "property", unitType: "APARTMENT" }), true);
  const csv = await response.text();
  expect(csv).toContain("Avtalsbeläggning;1;Tillgänglig utan aktuellt avtal;2026-03-30;Testfastighet");
  expect(csv).toContain(RENTAL_OCCUPANCY_DEFINITION);
  expect(mocks.units).not.toHaveBeenCalled();
  expect(buildReportMeasures({ ...snapshot, groups: [] }).find(m => m.key === "occupancy-share")).toMatchObject({ current: 0, previous: null });
});

it("K82 blocks ambiguous filters and a stale export after the summary changes", async () => {
  vi.stubGlobal("React", React);
  const html = renderToStaticMarkup(await AdminReportsPage({ searchParams: Promise.resolve({
    fran: snapshot.from, till: snapshot.to, typ: "APARTMENT", jamfor: "ingen", fastighet: "property",
  }) }));
  const url = "https://app.example.invalid" + html.match(/href="(\/admin\/rapporter\/export\?[^"]+)"/)![1].replaceAll("&amp;", "&");
  expect((await GET(new Request(url))).status).toBe(200);
  expect((await GET(new Request(url + "&typ=OFFICE"))).status).toBe(400);
  mocks.snapshot.mockResolvedValue({ ...snapshot, groups: [] });
  expect((await GET(new Request(url))).status).toBe(409);
  expect(mocks.audit).toHaveBeenCalledTimes(1);
});
