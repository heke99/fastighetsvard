import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import AdminDashboardPage from "@/app/admin/page";

const mocks = vi.hoisted(() => ({ user: vi.fn(), metrics: vi.fn(), overview: vi.fn(), occupancy: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/lib/repositories/admin-records", () => ({
  getAdminDashboardMetrics: mocks.metrics,
  getAdminDashboardPropertyOverview: mocks.overview,
  getAdminInvoiceCurrencyMetrics: vi.fn(),
}));
vi.mock("@/lib/repositories/rental-occupancy", () => ({ getRentalOccupancy: mocks.occupancy }));

afterEach(() => vi.unstubAllGlobals());

it("keeps the admin dashboard usable through an isolated occupancy failure and recovery", async () => {
  vi.stubGlobal("React", React);
  mocks.user.mockResolvedValue({
    organizationId: "org", permissions: ["units:read", "reports:read"], roleSlugs: ["org-admin"], roleNames: [],
  });
  mocks.metrics.mockResolvedValue({ totalUnits: 2, rentedUnits: 1, availableUnits: 1, upcomingUnits: 0 });
  mocks.overview.mockResolvedValue(null);
  mocks.occupancy.mockRejectedValueOnce(new Error("private database details")).mockResolvedValueOnce({
    referenceDay: "2026-12-03", eligible: 2, occupied: 1, vacant: 0, available: 1, property: null, unitType: null,
  });

  const searchParams = Promise.resolve({ fastighet: "test-property" });
  const failed = renderToStaticMarkup(await AdminDashboardPage({ searchParams }));
  expect(failed).toContain("Objekt öppna för ansökan");
  expect(failed).toContain('href="/admin/objekt?status=available"');
  expect(failed).toContain("Avtalsbeläggningen är tillfälligt otillgänglig");
  expect(failed).not.toContain("private database details");

  const recovered = renderToStaticMarkup(await AdminDashboardPage({ searchParams }));
  expect(recovered).toContain("Aktuell avtalsbeläggning");
  expect(recovered).not.toContain("tillfälligt otillgänglig");
  expect(mocks.occupancy).toHaveBeenNthCalledWith(1, "test-property");
});
