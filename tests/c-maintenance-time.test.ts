import { it, vi, expect, afterEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import MyMaintenancePage from "@/app/(portal)/mina-sidor/felanmalan/page";
import MaintenanceDetailPage from "@/app/(portal)/mina-sidor/felanmalan/[id]/page";

const request = vi.hoisted(() => ({
  id: "request", requestNumber: "1", title: "Ärende", category: "Kök", status: "CLOSED",
  createdAt: "2026-12-19T23:30:00", updatedAt: "2026-12-19T23:30:00",
  room: "Badrum", discoveredAt: "2026-12-17T00:00:00", attachments: [], comments: [], statusHistory: [],
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => ({ personId: "person" }) }));
vi.mock("@/lib/repositories/public-catalog", () => ({ getCurrentActiveTenancy: async () => null }));
vi.mock("@/lib/repositories/portal-records", () => ({
  listMyMaintenanceHistoryPage: async () => ({ items: [request], total: 1 }),
  getMyMaintenanceRequest: async () => request,
}));
vi.mock("@/app/(portal)/mina-sidor/felanmalan/[id]/AttachmentForm", () => ({ AttachmentForm: () => null }));
vi.mock("@/app/(portal)/mina-sidor/felanmalan/[id]/ReplyForm", () => ({ ReplyForm: () => null }));
afterEach(() => vi.unstubAllGlobals());

it("F08 – samma svenska datum i ärendelista och detalj", async () => {
  vi.stubGlobal("React", React);
  const list = renderToStaticMarkup(await MyMaintenancePage({ searchParams: Promise.resolve({}) }));
  const detail = renderToStaticMarkup(await MaintenanceDetailPage({ params: Promise.resolve({ id: request.id }) }));
  expect(detail).toContain("Badrum");
  expect(detail).toContain("2026-12-17");
  expect(detail).toContain("20 december 2026");
  expect(list.match(/2026-12-\d\d/)?.[0]).toBe("2026-12-20");
});

it("F08 summer UTC timestamps cross midnight in Stockholm without shifting discovery dates", async () => {
  vi.stubGlobal("React", React);
  const old = request.createdAt;
  try {
    request.createdAt = "2026-07-14T22:15:00";
    const list = renderToStaticMarkup(await MyMaintenancePage({ searchParams: Promise.resolve({}) }));
    const detail = renderToStaticMarkup(await MaintenanceDetailPage({ params: Promise.resolve({ id: request.id }) }));
    expect(list).toContain("2026-07-15");
    expect(detail).toContain("15 juli 2026");
    expect(detail).toContain("2026-12-17");
  } finally { request.createdAt = old; }
});
