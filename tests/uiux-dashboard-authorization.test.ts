import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ from: vi.fn(), user: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: mocks.from }) }));
import { getAdminDashboardMetrics, listAdminInvoices } from "@/lib/repositories/admin-records";
import { listingPropertyChoices } from "@/lib/repositories/listing-property-choices";

const queries: Array<{ table: string; query: Record<string, any> }> = [];
beforeEach(() => {
  vi.clearAllMocks(); queries.length = 0;
  mocks.from.mockImplementation((table: string) => {
    const query: Record<string, any> = {};
    for (const method of ["select", "lt", "is", "eq", "neq", "in", "not", "gte", "lte", "or", "order", "range"]) query[method] = vi.fn(() => query);
    query.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: null, count: 7, error: null }).then(resolve);
    queries.push({ table, query }); return query;
  });
});
describe("visible listing property filters", () => {
  it("searches and pages only the assigned properties without requiring reports access", async () => {
    mocks.user.mockResolvedValue({ organizationId: "org-a", permissions: [], propertyPermissions: [{ propertyId: "property-a", permissions: ["listings:read"] }] });
    const result = await listingPropertyChoices("Provvägen", 2);
    expect(result?.total).toBe(7);
    expect(queries.map(item => item.table)).toEqual(["Property"]);
    expect(queries[0].query.eq).toHaveBeenCalledWith("organizationId", "org-a");
    expect(queries[0].query.in).toHaveBeenCalledWith("id", ["property-a"]);
    expect(queries[0].query.range).toHaveBeenCalledWith(20, 39);
  });
  it("does not query property choices for a person without listing access", async () => {
    mocks.user.mockResolvedValue({ organizationId: "org-a", permissions: [] });
    expect(await listingPropertyChoices()).toBeNull();
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
describe("role-relevant dashboard data", () => {
  it("K95 uses separate organization-scoped counts for dates and missing bookings", async () => {
    mocks.user.mockResolvedValue({ organizationId: "org-a", permissions: ["contracts:read"] });
    const metrics = await getAdminDashboardMetrics("org-a");
    expect(metrics).toMatchObject({ startedMoveIns: 7, missedMoveIns: 7, unbookedMoveIns: 7 });
    const moves = queries.filter(row => row.query.eq.mock.calls.some(([key]: string[]) => key === "moveInWork.organizationId"));
    expect(moves).toHaveLength(4);
    expect(moves[1].query.lt).toHaveBeenCalledWith("startDate", expect.any(String));
    expect(moves[2].query.lt).toHaveBeenCalledWith("moveInWork.scheduledAt", expect.any(String));
    expect(moves[3].query.is).toHaveBeenCalledWith("moveInWork.scheduledAt", null);
  });
  it("reads only maintenance and work orders for the operational reader", async () => {
    mocks.user.mockResolvedValue({ organizationId: "org-a", permissions: ["maintenance:read", "workorders:read"] });
    const metrics = await getAdminDashboardMetrics("org-a");
    expect(queries.map(item => item.table)).toEqual(["MaintenanceRequest", "WorkOrder"]);
    expect(metrics.activeMaintenanceRequests).toBe(7);
    expect(metrics.overdueInvoices).toBe(0);
    for (const { query } of queries) expect(query.eq).toHaveBeenCalledWith("organizationId", "org-a");
  });
  it("does not infer organization-wide data access from property assignments", async () => {
    mocks.user.mockResolvedValue({ organizationId: "org-a", permissions: [], propertyPermissions: [{ propertyId: "a", permissions: ["listings:read"] }] });
    const metrics = await getAdminDashboardMetrics("org-a");
    expect(Object.values(metrics).every(value => value === 0)).toBe(true);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("counts and pages the same overdue invoice view while retaining source-status filters", async () => {
    mocks.user.mockResolvedValue({ organizationId: "org-a", permissions: ["invoices:read"] });
    const metrics = await getAdminDashboardMetrics("org-a");
    const page = await listAdminInvoices("org-a", "overdue_group", 2, "person-a");
    await listAdminInvoices("org-a", "OVERDUE");

    expect(metrics.overdueInvoices).toBe(7);
    expect(page.total).toBe(7);
    expect(queries.map(item => item.table)).toEqual(["admin_overdue_invoices", "admin_overdue_invoices", "Invoice"]);
    expect(queries[0].query.select).toHaveBeenCalledWith("id", { count: "exact", head: true });
    expect(queries[1].query.eq).toHaveBeenCalledWith("personId", "person-a");
    expect(queries[1].query.range).toHaveBeenCalledWith(50, 99);
    expect(queries[1].query.in).not.toHaveBeenCalled();
    expect(queries[2].query.eq).toHaveBeenCalledWith("status", "OVERDUE");
    for (const { query } of queries) expect(query.eq).toHaveBeenCalledWith("organizationId", "org-a");
  });
  it("rejects foreign and unauthenticated organizations before querying", async () => {
    for (const user of [null, { organizationId: "org-b", permissions: ["*"] }]) {
      mocks.user.mockResolvedValue(user);
      await expect(getAdminDashboardMetrics("org-a")).rejects.toThrow("åtkomst");
    }
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
