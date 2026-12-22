import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: mocks.from }) }));
import { listAdminContracts, listAdminTerminations, listAdminWebhooks, listAdminIntegrations } from "@/lib/repositories/admin-records";

function emptyQuery() {
  const query: Record<string, any> = {};
  for (const method of ["select", "is", "ilike", "eq", "neq", "in", "gte", "lte", "lt", "order", "range", "limit"]) query[method] = vi.fn(() => query);
  query.then = (resolve: (value: object) => unknown) => Promise.resolve({ data: [], error: null, count: 0 }).then(resolve);
  return query;
}
const queries = new Map<string, ReturnType<typeof emptyQuery>>();
beforeEach(() => {
  vi.clearAllMocks(); queries.clear();
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-28T23:30:00Z"));
  mocks.from.mockImplementation((table: string) => { const query = emptyQuery(); queries.set(table, query); return query; });
});
afterEach(() => vi.useRealTimers());

describe("dashboard drilldown uses the counted population before pagination", () => {
  it("counts open move-in cases before paginating the Stockholm 30-day window", async () => {
    await listAdminContracts("org-a", "move_in_30_days", 2);
    const query = queries.get("Contract")!;
    expect(query.eq).toHaveBeenCalledWith("organizationId", "org-a");
    expect(query.eq).toHaveBeenCalledWith("status", "ACTIVE");
    expect(query.eq).toHaveBeenCalledWith("moveInWork.organizationId", "org-a");
    expect(query.in).toHaveBeenCalledWith("moveInWork.status", ["PENDING", "IN_PROGRESS"]);
    expect(query.gte).toHaveBeenCalledWith("startDate", "2026-11-29");
    expect(query.lt).toHaveBeenCalledWith("startDate", "2026-12-30");
    expect(query.range).toHaveBeenCalledWith(50, 99);
  });
  it("excludes cancelled terminations and bounds both ends of the move-out window", async () => {
    await listAdminTerminations("org-a", 3, true);
    const query = queries.get("Termination")!;
    expect(query.eq).toHaveBeenCalledWith("organizationId", "org-a");
    expect(query.neq).toHaveBeenCalledWith("status", "CANCELLED");
    expect(query.gte).toHaveBeenCalledWith("effectiveEndDate", "2026-11-28");
    expect(query.lte).toHaveBeenCalledWith("effectiveEndDate", "2026-12-28");
    expect(query.range).toHaveBeenCalledWith(100, 149);
  });
  it("filters webhook delivery failures while retaining other independent sections", async () => {
    await listAdminWebhooks("org-a", { subscriptions: 1, deliveries: 2, inbound: 1 }, true);
    expect(queries.get("WebhookDelivery")!.in).toHaveBeenCalledWith("status", ["FAILED", "DEAD_LETTER"]);
    expect(queries.get("WebhookDelivery")!.range).toHaveBeenCalledWith(50, 99);
    expect(queries.get("WebhookSubscription")!.in).not.toHaveBeenCalled();
    expect(queries.get("InboundWebhookEvent")!.in).not.toHaveBeenCalled();
  });
  it("filters failed sync jobs without changing the pending-review population", async () => {
    await listAdminIntegrations("org-a", { connections: 1, jobs: 2, reviews: 1 }, "", true);
    expect(queries.get("IntegrationSyncJob")!.eq).toHaveBeenCalledWith("status", "FAILED");
    expect(queries.get("IntegrationSyncJob")!.range).toHaveBeenCalledWith(50, 99);
    expect(queries.get("SyncReviewItem")!.eq).toHaveBeenCalledWith("status", "PENDING");
    expect(queries.get("Person")!.eq).toHaveBeenCalledWith("protectedIdentity", false);
  });
  it("ordinary lists remain unrestricted by dashboard-only filters", async () => {
    await listAdminTerminations("org-a");
    expect(queries.get("Termination")!.gte).not.toHaveBeenCalled();
    await listAdminWebhooks("org-a");
    expect(queries.get("WebhookDelivery")!.in).not.toHaveBeenCalled();
    await listAdminIntegrations("org-a");
    expect(queries.get("IntegrationSyncJob")!.eq.mock.calls).toEqual([["organizationId", "org-a"]]);
  });
});

it("K95 separates contractual start, missed appointment and missing appointment", async () => {
  await listAdminContracts("org-a", "move_in_overdue");
  expect(queries.get("Contract")!.lt).toHaveBeenCalledWith("startDate", "2026-11-29");
  await listAdminContracts("org-a", "move_in_time_passed");
  expect(queries.get("Contract")!.lt).toHaveBeenCalledWith("moveInWork.scheduledAt", "2026-11-28T23:30:00.000Z");
  await listAdminContracts("org-a", "move_in_unbooked");
  expect(queries.get("Contract")!.is).toHaveBeenCalledWith("moveInWork.scheduledAt", null);
});

it("K91 pages customer candidates separately from pending reviews", async () => {
  await listAdminIntegrations("org-a", {connections:1,jobs:1,reviews:3,persons:2}, "Test One");
  const people = queries.get("Person")!;
  expect(people.eq).toHaveBeenCalledWith("protectedIdentity", false);
  expect(people.ilike).toHaveBeenCalledWith("customer_search", "%Test One%");
  expect(people.order.mock.calls).toEqual([["lastName"],["firstName"],["id"]]);
  expect(people.range).toHaveBeenCalledWith(50,99);
  expect(queries.get("SyncReviewItem")!.range).toHaveBeenCalledWith(100,149);
});
