import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MockProvider } from "@/lib/integrations/mock-provider";
import { fetchSyncSourcePage, processIntegrationSyncQueue } from "@/lib/integrations/sync-worker";
import { SyncJobError, type DurableSyncJob, type SyncItem } from "@/lib/repositories/sync-jobs";

const mocks = vi.hoisted(() => ({
  getProvider: vi.fn(), customer: vi.fn(), invoice: vi.fn(), payment: vi.fn(),
  claim: vi.fn(), append: vi.fn(), failPhase: vi.fn(), finish: vi.fn(), pending: vi.fn(), settle: vi.fn(),
}));
vi.mock("@/lib/integrations/sync", () => ({ getProviderForConnection: mocks.getProvider,
  syncCustomerRecord: mocks.customer, upsertExternalInvoice: mocks.invoice, upsertExternalPayment: mocks.payment }));
vi.mock("@/lib/repositories/sync-jobs", async (original) => ({
  ...await original<typeof import("@/lib/repositories/sync-jobs")>(),
  claimNextSyncJob: mocks.claim, appendSyncPage: mocks.append, failSyncPhase: mocks.failPhase,
  finishSyncItem: mocks.finish, pendingSyncItems: mocks.pending, settleSyncJob: mocks.settle,
}));

let job: DurableSyncJob;
let items: (SyncItem & { done?: boolean; failed?: boolean })[];
beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  job = { id: "job", organizationId: "org", connectionId: "connection", jobType: "customers", status: "PENDING", claimToken: "claim",
    checkpoint: {}, itemsTotal: 0, itemsProcessed: 0, itemsCreated: 0, itemsUpdated: 0, itemsFailed: 0, error: null };
  items = [];
  mocks.claim.mockImplementation(async () => job.status === "PENDING" ? { ...job, status: "RUNNING" } : null);
  mocks.getProvider.mockResolvedValue({ provider: new MockProvider({}), connection: { provider: "mock" } });
  mocks.customer.mockResolvedValue("updated");
  mocks.invoice.mockResolvedValue("created");
  mocks.payment.mockResolvedValue("created");
  mocks.append.mockImplementation(async (_job, domain, _cursor, nextCursor, rows) => {
    for (const row of rows) items.push({ id: `${domain}:${row.externalId}`, externalId: row.externalId, domain, payload: row, receipts: {} });
    job.checkpoint[domain] = { state: nextCursor === null ? "LOADED" : "LOADING", cursor: nextCursor };
    job.itemsTotal = items.length;
    return { ...job, status: "RUNNING" };
  });
  mocks.pending.mockImplementation(async (_job, limit) => items.filter(item => !item.done && !item.failed).slice(0, limit));
  mocks.finish.mockImplementation(async (_job, itemId, outcome, error) => {
    const item = items.find(row => row.id === itemId)!;
    if (error) item.failed = true;
    else { expect(outcome).toMatch(/created|updated|skipped|review/); item.done = true; }
    return true;
  });
  mocks.failPhase.mockImplementation(async (_job, domain) => {
    job.checkpoint[domain] = { state: "LOADING", failures: 1, nextAttemptAt: "2100-01-01T00:00:00.000Z" };
    return { ...job, status: "RUNNING" };
  });
  mocks.settle.mockImplementation(async () => {
    const domains = job.jobType === "full" ? ["customers", "invoices", "payments"] : [job.jobType];
    job.status = items.some(item => !item.done && !item.failed) || domains.some(domain => job.checkpoint[domain]?.state !== "LOADED")
      ? "PENDING" : items.some(item => item.failed) ? "COMPLETED_WITH_ERRORS" : "COMPLETED";
    return job;
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe("durable integration worker orchestration", () => {
  it("works on a ready job in the same round after a terminal claim failure", async () => {
    mocks.claim.mockResolvedValueOnce({ discarded: true });
    mocks.getProvider.mockResolvedValue({ provider: new MockProvider({ customers: [] }), connection: { provider: "mock" } });

    await expect(processIntegrationSyncQueue({ maxJobs: 3 })).resolves.toMatchObject({ claimed: 1, completed: 1, failed: 1 });
    expect(mocks.claim).toHaveBeenCalledTimes(3);
    expect(mocks.getProvider.mock.calls).toEqual([["connection", "org"]]);
  });

  it("counts a discarded row against the existing job budget", async () => {
    mocks.claim.mockResolvedValueOnce({ discarded: true });

    await expect(processIntegrationSyncQueue({ maxJobs: 1 })).resolves.toMatchObject({ claimed: 0, completed: 0, failed: 1 });
    expect(mocks.claim).toHaveBeenCalledTimes(1);
    expect(mocks.getProvider).not.toHaveBeenCalled();
  });

  it("continues 500 cursor rows across bounded invocations without refetching completed pages", async () => {
    const source = Array.from({ length: 500 }, (_, index) => ({ externalId: `customer-${index}`, name: `Synthetic ${index}` }));
    const provider = new MockProvider({ customers: source });
    const fetchPage = vi.spyOn(provider, "fetchSyncPage");
    mocks.getProvider.mockResolvedValue({ provider, connection: { provider: "mock" } });

    const first = await processIntegrationSyncQueue({ organizationId: "org", jobId: "job", maxJobs: 1 });
    expect(first).toMatchObject({ claimed: 1, pending: 1, processed: 400 });
    expect(items.filter(item => item.done)).toHaveLength(400);
    const second = await processIntegrationSyncQueue({ organizationId: "org", jobId: "job", maxJobs: 1 });
    expect(second).toMatchObject({ claimed: 1, completed: 1, processed: 100 });
    expect(fetchPage).toHaveBeenCalledTimes(10);
    expect(fetchPage.mock.calls.map(([, cursor]) => cursor)).toEqual([null, "50", "100", "150", "200", "250", "300", "350", "400", "450"]);
    expect(mocks.customer).toHaveBeenCalledTimes(500);
    expect(new Set(mocks.customer.mock.calls.map(([, , row]) => row.externalId)).size).toBe(500);
    expect(mocks.pending.mock.calls.every(([, limit]) => limit === 20)).toBe(true);
    expect(mocks.claim).toHaveBeenCalledWith("org", "job");
  });

  it("continues independent domains when one source is temporarily unavailable", async () => {
    job.jobType = "full";
    const provider = new MockProvider({});
    const fetchPage = vi.spyOn(provider, "fetchSyncPage").mockImplementation(async domain => {
      if (domain === "customers") throw new Error("Private provider error including account data");
      return { items: [], nextCursor: null };
    });
    mocks.getProvider.mockResolvedValue({ provider, connection: { provider: "mock" } });
    const result = await processIntegrationSyncQueue({ maxJobs: 1 });
    expect(result.pending).toBe(1);
    expect(fetchPage.mock.calls.map(([domain]) => domain)).toEqual(["customers", "invoices", "payments"]);
    expect(mocks.failPhase).toHaveBeenCalledWith(expect.anything(), "customers", "source_unavailable", false);
    expect(JSON.stringify(mocks.failPhase.mock.calls)).not.toContain("Private provider");
  });

  it("stops on lease loss without finishing the item or settling the successor's job", async () => {
    mocks.getProvider.mockResolvedValue({ provider: new MockProvider({ customers: [{ externalId: "c", name: "Synthetic" }] }), connection: { provider: "mock" } });
    mocks.customer.mockRejectedValue(new SyncJobError("PT409", "integration_sync_lease_lost"));
    expect(await processIntegrationSyncQueue({ maxJobs: 1 })).toMatchObject({ failed: 1, processed: 0 });
    expect(mocks.finish).not.toHaveBeenCalled();
    expect(mocks.settle).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith("FaddeBo integration sync worker paused", { code: "database_PT409", leaseLost: true });
  });

  it("records an invalid row separately and continues the remaining source rows", async () => {
    mocks.getProvider.mockResolvedValue({ provider: new MockProvider({ customers: [
      { externalId: "bad", name: "x".repeat(501) }, { externalId: "good", name: "Synthetic" },
    ] }), connection: { provider: "mock" } });
    expect(await processIntegrationSyncQueue({ maxJobs: 1 })).toMatchObject({ failed: 1, processed: 1 });
    expect(mocks.customer).toHaveBeenCalledTimes(1);
    expect(mocks.finish).toHaveBeenCalledWith(expect.anything(), "customers:bad", null, "invalid_source_row");
    expect(mocks.finish).toHaveBeenCalledWith(expect.anything(), "customers:good", "updated");
  });

  it("releases setup failures through the database retry policy", async () => {
    mocks.getProvider.mockRejectedValue(new Error("Private decrypted provider settings"));
    expect(await processIntegrationSyncQueue({ maxJobs: 1 })).toMatchObject({ failed: 1 });
    expect(mocks.settle).toHaveBeenCalledWith(expect.objectContaining({ id: "job" }), "source_unavailable");
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("Private decrypted");
  });
});

describe("provider page limits", () => {
  it("rejects non-advancing cursors and oversized legacy fetches", async () => {
    const provider = new MockProvider({});
    vi.spyOn(provider, "fetchSyncPage").mockResolvedValue({ items: [], nextCursor: "same" });
    await expect(fetchSyncSourcePage(provider, "customers", "same")).rejects.toThrow("invalid_sync_page");
    const legacy = { ...provider, fetchSyncPage: undefined, fetchCustomers: async () => Array.from({ length: 101 }, (_, index) => ({ externalId: String(index), name: "Synthetic" })) };
    await expect(fetchSyncSourcePage(legacy as unknown as MockProvider, "customers", null)).rejects.toThrow("pagination_required");
  });

  it("bounds a provider that never resolves", async () => {
    vi.useFakeTimers();
    const provider = new MockProvider({});
    vi.spyOn(provider, "fetchSyncPage").mockImplementation(() => new Promise(() => undefined));
    const rejection = expect(fetchSyncSourcePage(provider, "customers", null, 50)).rejects.toThrow("sync_source_timeout");
    await vi.advanceTimersByTimeAsync(50);
    await rejection;
    expect(vi.getTimerCount()).toBe(0);
  });
});
