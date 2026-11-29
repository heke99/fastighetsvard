import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ from: vi.fn(), user: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: mocks.from }) }));
import { getAdminDashboardMetrics } from "@/lib/repositories/admin-records";
import { listingPropertyChoices } from "@/lib/repositories/listing-property-choices";

const queries: Array<{ table: string; query: Record<string, any> }> = [];
beforeEach(() => {
  vi.clearAllMocks(); queries.length = 0;
  mocks.from.mockImplementation((table: string) => {
    const query: Record<string, any> = {};
    for (const method of ["select", "eq", "neq", "in", "not", "gte", "lte", "or", "order", "range"]) query[method] = vi.fn(() => query);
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
  it("rejects foreign and unauthenticated organizations before querying", async () => {
    for (const user of [null, { organizationId: "org-b", permissions: ["*"] }]) {
      mocks.user.mockResolvedValue(user);
      await expect(getAdminDashboardMetrics("org-a")).rejects.toThrow("åtkomst");
    }
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
