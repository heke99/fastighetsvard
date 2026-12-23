import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ from: vi.fn(), user: vi.fn(), rpc: vi.fn(), sessionFrom: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: mocks.from, rpc: mocks.rpc }) }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: () => ({ from: mocks.sessionFrom }) }));
import { getAdminDashboardMetrics, listAdminInvoices } from "@/lib/repositories/admin-records";
import { listingPropertyChoices } from "@/lib/repositories/listing-property-choices";

const queries: Array<{ table: string; query: Record<string, any> }> = [];
beforeEach(() => {
  vi.clearAllMocks(); queries.length = 0;
  // Retain full coverage of per-table filters when the migration is absent.
  mocks.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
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
  it("retains all 19 legacy reads only when the RPC is missing, without doubling the session count", async () => {
    mocks.user.mockResolvedValue({ id: "staff", organizationId: "org-a", permissions: ["*"] });
    mocks.sessionFrom.mockImplementation(mocks.from);
    const { paidAmount, ...counts } = await getAdminDashboardMetrics("org-a");
    expect(paidAmount).toBe(0);
    expect(Object.values(counts)).toEqual(Array(19).fill(7));
    expect(queries).toHaveLength(19);
    expect(mocks.sessionFrom).toHaveBeenCalledTimes(1);
  });
  it("uses only one service call plus the session-scoped opening count for all 19 metrics", async () => {
    mocks.user.mockResolvedValue({ id: "staff", organizationId: "org-a", permissions: ["*"] });
    const data = {
      totalUnits: 11, rentedUnits: 2, upcomingUnits: 3, forSaleUnits: 4, publishedListings: 5, activeApplications: 6,
      contractsAwaitingSignature: 7, upcomingMoveIns: 8, startedMoveIns: 9, missedMoveIns: 10, unbookedMoveIns: 11,
      overdueInvoices: 12, activeMaintenanceRequests: 13, urgentWorkOrders: 14, upcomingMoveOuts: 15,
      failedWebhooks: 16, pendingReviewItems: 17, failedSyncJobs: 18,
    };
    mocks.rpc.mockResolvedValue({ data: { ...data, availableUnits: 999 }, error: null });
    mocks.sessionFrom.mockImplementation(mocks.from);
    expect(await getAdminDashboardMetrics("org-a")).toEqual({ ...data, availableUnits: 7, paidAmount: 0 });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith("admin_overview_counts", {
      p_organization_id: "org-a", p_actor_user_id: "staff", p_now: expect.any(String),
    });
    expect(mocks.sessionFrom).toHaveBeenCalledWith("admin_units_open_for_application");
    expect(queries.map(item => item.table)).toEqual(["admin_units_open_for_application"]);
  });
  it("only exposes permitted counts and never retries database errors or malformed aggregates", async () => {
    mocks.user.mockResolvedValue({ id: "staff", organizationId: "org-a", permissions: ["maintenance:*"] });
    mocks.rpc.mockResolvedValueOnce({ data: { activeMaintenanceRequests: 4, overdueInvoices: 5 }, error: null });
    expect(await getAdminDashboardMetrics("org-a")).toMatchObject({ activeMaintenanceRequests: 4, overdueInvoices: 0 });
    for (const response of [{ error: { code: "42501" } }, { error: { code: "57014" } }, { data: {} }]) {
      mocks.rpc.mockResolvedValueOnce(response);
      await expect(getAdminDashboardMetrics("org-a")).rejects.toThrow("Dashboardmått");
    }
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.sessionFrom).not.toHaveBeenCalled();
  });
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
    expect(mocks.rpc).not.toHaveBeenCalled();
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
