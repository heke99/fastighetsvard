import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/internal/webhooks/process/route";
import { attemptDelivery, processPendingDeliveries, processWebhookCronBatches } from "@/lib/services/webhooks";

const mocks = vi.hoisted(() => ({
  claim: vi.fn(),
  readOperationalQueueHealth: vi.fn(),
  dispatchOutbox: vi.fn(),
  inboundAccounting: vi.fn(),
  maintenanceMail: vi.fn(),
  portalMail: vi.fn(),
  integrationSync: vi.fn(),
  retryListingMediaDeletions: vi.fn(),
  cleanupListingMediaStaging: vi.fn(),
  reconcileUnsignedRentalReservations: vi.fn(),
  cleanupMaintenanceStaging: vi.fn(),
  purgeExpiredTenantImportSources: vi.fn(),
  getCurrentUser: vi.fn(),
  getDelivery: vi.fn(),
  recordAttempt: vi.fn(),
  send: vi.fn(),
}));

vi.mock("@/lib/repositories/operational-queue-health", () => ({ readOperationalQueueHealth: mocks.readOperationalQueueHealth }));
vi.mock("@/lib/repositories/maintenance-files", () => ({ cleanupMaintenanceStaging: mocks.cleanupMaintenanceStaging }));
vi.mock("@/lib/repositories/tenant-import-records", () => ({ purgeExpiredTenantImportSources: mocks.purgeExpiredTenantImportSources }));
vi.mock("@/lib/repositories/rental-operations", () => ({ reconcileUnsignedRentalReservations: mocks.reconcileUnsignedRentalReservations }));
vi.mock("@/lib/repositories/listing-media-staging", () => ({ cleanupListingMediaStaging: mocks.cleanupListingMediaStaging }));
vi.mock("@/lib/repositories/listing-media-deletion", () => ({ retryListingMediaDeletions: mocks.retryListingMediaDeletions }));
vi.mock("@/lib/services/maintenance-mail", () => ({ processMaintenanceMailQueue: mocks.maintenanceMail }));
vi.mock("@/lib/services/portal-mail", () => ({ processPortalMailQueue: mocks.portalMail }));
vi.mock("@/lib/integrations/sync-worker", () => ({ processIntegrationSyncQueue: mocks.integrationSync }));
vi.mock("@/lib/services/inbound-accounting", () => ({ processInboundAccountingWebhooks: mocks.inboundAccounting }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/webhook-destination", () => ({ sendPublicWebhook: mocks.send }));
vi.mock("@/lib/repositories/webhook-records", () => ({
  claimWebhookDeliveries: mocks.claim,
  dispatchOutboxWebhooks: mocks.dispatchOutbox,
  dispatchWebhookEventRecords: vi.fn(),
  getWebhookDelivery: mocks.getDelivery,
  recordWebhookDeliveryAttempt: mocks.recordAttempt,
  resetWebhookDelivery: vi.fn(),
}));

const queueHealth = [{ queue: "webhook_delivery", pending: 1, retrying: 1, terminalFailures: 2, oldestPendingAt: "2026-12-01T12:00:00Z" }];
const url = "https://example.test/api/internal/webhooks/process";

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.stubEnv("CRON_SECRET", "test-cron-secret");
  mocks.claim.mockResolvedValue([]);
  mocks.readOperationalQueueHealth.mockResolvedValue(queueHealth);
  mocks.retryListingMediaDeletions.mockResolvedValue({ checked: 0, removed: 0 });
  mocks.cleanupListingMediaStaging.mockResolvedValue({ checked: 0, removed: 0 });
  mocks.reconcileUnsignedRentalReservations.mockResolvedValue({ checked: 0, expired: 0, requiresReview: 0 });
  mocks.cleanupMaintenanceStaging.mockResolvedValue({ removed: 0 });
  mocks.purgeExpiredTenantImportSources.mockResolvedValue(0);
  mocks.maintenanceMail.mockResolvedValue({ sent: 0, failed: 0 });
  mocks.portalMail.mockResolvedValue({ enabled: false, sent: 0, skipped: 0, failed: 0 });
  mocks.integrationSync.mockResolvedValue({ claimed: 0, completed: 0, pending: 0, failed: 0, processed: 0 });
  mocks.inboundAccounting.mockResolvedValue({ processed: 0, discarded: 0, failed: 0 });
  mocks.dispatchOutbox.mockResolvedValue({ processed: 2, deliveries: 3, failed: 0 });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("webhook queue routes", () => {
  it("accepts the cron secret on GET and does not grant GET to an admin session", async () => {
    mocks.getCurrentUser.mockResolvedValue({ permissions: ["webhooks:update"] });

    const denied = await GET(new NextRequest(url));
    expect(denied.status).toBe(403);
    expect(mocks.getCurrentUser).not.toHaveBeenCalled();
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(console.info).not.toHaveBeenCalled();

    const accepted = await GET(new NextRequest(url, {
      headers: { authorization: "Bearer test-cron-secret" },
    }));
    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toEqual({
      data: {
        delivered: 0, failed: 0,
        outbox: { processed: 2, deliveries: 3, failed: 0 },
        accounting: { processed: 0, discarded: 0, failed: 0 },
        maintenanceMail: { sent: 0, failed: 0 },
        portalMail: { enabled: false, sent: 0, skipped: 0, failed: 0 },
        integrationSync: { claimed: 0, completed: 0, pending: 0, failed: 0, processed: 0 },
      },
      queueHealth,
      cleanup: { listing: { checked: 0, removed: 0 }, listingStaging: { checked: 0, removed: 0 }, maintenance: { removed: 0 }, importSourcesRemoved: 0, reservationExpiry: { checked: 0, expired: 0, requiresReview: 0 } },
    });
    expect(mocks.dispatchOutbox.mock.invocationCallOrder[0]).toBeLessThan(mocks.claim.mock.invocationCallOrder[0]);
    expect(mocks.claim).toHaveBeenCalledWith(5);
    expect(mocks.retryListingMediaDeletions).toHaveBeenCalledOnce();
    expect(console.info).toHaveBeenCalledOnce();
    expect(JSON.parse(vi.mocked(console.info).mock.calls[0][0])).toMatchObject({
      event: "faddebo.cron.completed", status: 200, queueResponseOk: true, cleanupOk: true,
    });
  });

  it("rejects session users for the global queue even when they are owners", async () => {
    mocks.getCurrentUser.mockResolvedValue({ permissions: [], roleSlugs: [] });
    expect((await POST(new NextRequest(url, { method: "POST" }))).status).toBe(403);
    expect(mocks.claim).not.toHaveBeenCalled();

    mocks.getCurrentUser.mockResolvedValue({ permissions: ["webhooks:update"], roleSlugs: ["property-manager"] });
    expect((await POST(new NextRequest(url, { method: "POST" }))).status).toBe(403);
    mocks.getCurrentUser.mockResolvedValue({ permissions: ["webhooks:update"], roleSlugs: ["superadmin"] });
    expect((await POST(new NextRequest(url, { method: "POST" }))).status).toBe(403);
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.dispatchOutbox).not.toHaveBeenCalled();
    expect(mocks.inboundAccounting).not.toHaveBeenCalled();
    expect(mocks.maintenanceMail).not.toHaveBeenCalled();
    expect(mocks.portalMail).not.toHaveBeenCalled();

    const scheduled = await POST(new NextRequest(url, {
      method: "POST", headers: { authorization: "Bearer test-cron-secret" },
    }));
    expect(scheduled.status).toBe(200);
    expect(mocks.claim).toHaveBeenCalledWith(5);
    expect(console.info).not.toHaveBeenCalled();
  });

  it.each([200, 503])("logs only whitelisted completion values for HTTP %i", async status => {
    const sensitive = { jobId: "private-job", personId: "private-person", email: "private@example.test", token: "private-token", error: { message: "private-error" } };
    mocks.dispatchOutbox.mockResolvedValue({ processed: sensitive.token, deliveries: 3, failed: 0, payload: sensitive });
    mocks.inboundAccounting.mockResolvedValue({ processed: 2, discarded: 1, failed: 0, payload: sensitive });
    mocks.maintenanceMail.mockResolvedValue({ sent: 4, failed: 1, payload: sensitive });
    mocks.retryListingMediaDeletions.mockResolvedValue({ checked: 3, removed: status === 200 ? 3 : 2, payload: sensitive });
    mocks.cleanupMaintenanceStaging.mockResolvedValue({ removed: 5, payload: sensitive });

    const response = await GET(new NextRequest(url, { headers: { authorization: "Bearer test-cron-secret" } }));
    expect(response.status).toBe(status);
    expect((await response.json()).data.outbox.payload).toEqual(sensitive);
    expect(console.info).toHaveBeenCalledOnce();
    const call = vi.mocked(console.info).mock.calls[0];
    expect(call).toHaveLength(1);
    const entry = JSON.parse(call[0]);
    expect(entry).toEqual({
      event: "faddebo.cron.completed", status, durationMs: expect.any(Number),
      queueResponseOk: true, queueHealth, cleanupOk: status === 200,
      webhooksDelivered: 0, webhooksFailed: 0,
      outboxProcessed: 0, outboxDeliveries: 3, outboxFailed: 0,
      accountingProcessed: 2, accountingDiscarded: 1, accountingFailed: 0,
      maintenanceMailSent: 4, maintenanceMailFailed: 1,
      portalMailEnabled: false, portalMailSent: 0, portalMailSkipped: 0, portalMailFailed: 0,
      integrationSyncProcessed: 0, integrationSyncFailed: 0,
      listingChecked: 3, listingRemoved: status === 200 ? 3 : 2, listingStagingChecked: 0, listingStagingRemoved: 0, maintenanceStagingRemoved: 5, importSourcesRemoved: 0,
      reservationExpiryChecked: 0, reservationsExpired: 0, reservationsRequiringReview: 0,
    });
    expect(Number.isSafeInteger(entry.durationMs)).toBe(true);
    expect(entry.durationMs).toBeGreaterThanOrEqual(0);
    expect(call[0]).not.toContain("private-");
    expect(call[0]).not.toContain("private@example.test");
    expect(call[0]).not.toContain("test-cron-secret");
  });
});

it("reports a failed cleanup as 503", async () => {
  mocks.cleanupMaintenanceStaging.mockRejectedValue(new Error("cleanup failed"));
  const response = await GET(new NextRequest(url, {headers:{authorization:"Bearer test-cron-secret"}}));
  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({
    data: {
      outbox: { processed: 2, deliveries: 3, failed: 0 },
      accounting: { processed: 0, discarded: 0, failed: 0 },
      maintenanceMail: { sent: 0, failed: 0 },
    },
    cleanup: { listing: { checked: 0, removed: 0 }, listingStaging: { checked: 0, removed: 0 }, maintenance: null },
  });
});

it("surfaces a paused integration worker without suppressing independent queues", async () => {
  mocks.integrationSync.mockResolvedValue({ claimed: 1, completed: 0, pending: 0, failed: 1, processed: 3 });
  const response = await GET(new NextRequest(url, { headers: { authorization: "Bearer test-cron-secret" } }));
  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({ data: {
    integrationSync: { failed: 1, processed: 3 }, outbox: { processed: 2, deliveries: 3, failed: 0 },
  } });
  expect(mocks.inboundAccounting).toHaveBeenCalledOnce();
  expect(mocks.portalMail).toHaveBeenCalledOnce();
  expect(JSON.parse(vi.mocked(console.info).mock.calls[0][0])).toMatchObject({ integrationSyncFailed: 1, integrationSyncProcessed: 3 });
});

describe("webhook queue processing", () => {
  it("caps the batch and skips a subscription disabled after claiming", async () => {
    const send = mocks.send;
    mocks.claim.mockResolvedValue(["paused-delivery"]);
    mocks.getDelivery.mockResolvedValue({ status: "PENDING", subscription: { isActive: false } });

    expect(await processPendingDeliveries(50)).toEqual({ delivered: 0, failed: 1 });
    expect(mocks.claim).toHaveBeenCalledWith(5);
    expect(send).not.toHaveBeenCalled();
    expect(mocks.recordAttempt).not.toHaveBeenCalled();
  });

  it("continues to other deliveries even when fetching one record fails", async () => {
    const send = mocks.send.mockResolvedValue({ status: 204, ok: true });
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.claim.mockResolvedValue(["broken-record", "working-record"]);
    mocks.getDelivery.mockRejectedValueOnce(new Error("Database unavailable"));
    mocks.getDelivery.mockResolvedValueOnce({
      id: "working-record",
      eventId: "test-event",
      eventType: "contract.signed",
      status: "PENDING",
      attempts: 0,
      payload: {},
      subscription: { isActive: true, url: "https://example.test/deliver", secret: "test-secret" },
    });
    mocks.recordAttempt.mockResolvedValue({ status: "delivered" });

    try {
      expect(await processPendingDeliveries()).toEqual({ delivered: 1, failed: 1 });
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      log.mockRestore();
    }
  });

  it("does not deliver a paused subscription on an explicit attempt either", async () => {
    const send = mocks.send;
    mocks.getDelivery.mockResolvedValue({ status: "PENDING", subscription: { isActive: false } });
    expect(await attemptDelivery("paused-delivery")).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
});

it("FAD-018: overlapping workers in one runtime never send the same claimed delivery twice",async()=>{const delivery={id:"overlap",eventId:"event",eventType:"contract.signed",status:"PENDING",attempts:0,payload:{},subscription:{isActive:true,url:"https://example.test/deliver",secret:"fixture"}};mocks.claim.mockResolvedValue(["overlap","overlap"]);mocks.getDelivery.mockResolvedValue(delivery);mocks.send.mockResolvedValue({status:204,ok:true});mocks.recordAttempt.mockResolvedValue({status:"delivered"});await Promise.all([processPendingDeliveries(),processPendingDeliveries()]);expect(mocks.send).toHaveBeenCalledTimes(1);expect(mocks.recordAttempt).toHaveBeenCalledTimes(1);});
it.each([{status:"PENDING",subscription:{isActive:true,retiredAt:"2026-11-30"}},{status:"CANCELLED",subscription:{isActive:true}},{status:"PENDING",subscription:null}])("FAD-019: retired, missing or non-deliverable state never reaches transport",async delivery=>{mocks.getDelivery.mockResolvedValue(delivery);expect(await attemptDelivery("fixture")).toBe(false);expect(mocks.send).not.toHaveBeenCalled();expect(mocks.recordAttempt).not.toHaveBeenCalled();});

it("FAD-152: a full backlog is processed in three bounded batches",async()=>{let index=0;mocks.claim.mockImplementation(async()=>Array.from({length:5},()=>`delivery-${index++}`));mocks.getDelivery.mockImplementation(async(id:string)=>({id,eventId:id,eventType:"contract.signed",status:"PENDING",attempts:0,payload:{},subscription:{isActive:true,url:"https://example.test/deliver",secret:"fixture"}}));mocks.send.mockResolvedValue({status:204,ok:true});mocks.recordAttempt.mockResolvedValue({status:"delivered"});await expect(processWebhookCronBatches()).resolves.toEqual({delivered:15,failed:0});expect(mocks.claim.mock.calls).toEqual([[5],[5],[5]]);expect(mocks.send).toHaveBeenCalledTimes(15);});

it("FAD-014: inbound claim failure keeps independent queue and cleanup results",async()=>{mocks.inboundAccounting.mockRejectedValueOnce(new Error("fixture unavailable"));const response=await GET(new NextRequest(url,{headers:{authorization:"Bearer test-cron-secret"}}));expect(response.status).toBe(503);expect(await response.json()).toMatchObject({data:{accounting:null,outbox:{processed:2,deliveries:3,failed:0},maintenanceMail:{sent:0,failed:0}},cleanup:{maintenance:{removed:0}}});expect(mocks.portalMail).toHaveBeenCalledOnce();});
it("FAD-014: an incomplete outbox dispatch is visible in the scheduler result",async()=>{mocks.dispatchOutbox.mockResolvedValueOnce({processed:1,deliveries:1,failed:1});const response=await POST(new NextRequest(url,{method:"POST",headers:{authorization:"Bearer test-cron-secret"}}));expect(response.status).toBe(503);expect((await response.json()).data.outbox.failed).toBe(1);});
