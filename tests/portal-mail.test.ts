import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deliverPortalMail, processPortalMailQueue } from "@/lib/services/portal-mail";
import type { PortalMailJob } from "@/lib/repositories/portal-mail";

const mocks = vi.hoisted(() => ({ claim: vi.fn(), write: vi.fn(), finish: vi.fn(), context: vi.fn(), send: vi.fn(), render: vi.fn(),
  predicates: [] as Array<Array<[string, string, unknown]>> }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.claim, from: () => ({
  update: (values: unknown) => {
    mocks.write(values);
    const predicates: Array<[string, string, unknown]> = [];
    mocks.predicates.push(predicates);
    const query = {
      eq: (key: string, value: unknown) => { predicates.push([key, "eq", value]); return query; },
      gt: (key: string, value: unknown) => { predicates.push([key, "gt", value]); return query; },
      select: () => query, maybeSingle: mocks.finish,
    };
    return query;
  },
}) }) }));
vi.mock("@/lib/repositories/portal-mail", () => ({ getPortalMailContext: mocks.context }));
vi.mock("@/lib/email", () => ({ sendEmail: mocks.send, renderPortalNotificationEmail: mocks.render }));
vi.mock("@/lib/crypto", () => ({ encryptSecret: (value: string) => `encrypted:${value}`, decryptSecret: (value: string) => value.slice(10) }));

const makeJob = (): PortalMailJob => ({ id: "job", organizationId: "org", aggregateId: "message", eventType: "portal.mail.message",
  attemptCount: 1, payload: { kind: "message_received", personId: "person", firstAttemptAt: new Date().toISOString() } });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.predicates.length = 0;
  vi.stubEnv("PORTAL_EMAIL_ENABLED", "true");
  mocks.context.mockResolvedValue({ email: "recipient@example.invalid", kind: "message_received", path: "/mina-sidor/meddelanden" });
  mocks.render.mockImplementation((kind, to, { url }, idempotencyKey) => ({ from: "FaddeBo <info@faddebo.se>", to,
    replyTo: "info@faddebo.se", subject: "Nytt meddelande", html: `<p>${kind}</p>`, text: url, idempotencyKey }));
  mocks.finish.mockResolvedValue({ data: { id: "job" }, error: null });
  mocks.send.mockResolvedValue(undefined);
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("durable portal email delivery", () => {
  it("keeps the queue untouched until explicitly enabled after sender verification", async () => {
    vi.stubEnv("PORTAL_EMAIL_ENABLED", "false");
    await expect(processPortalMailQueue()).resolves.toEqual({ enabled: false, sent: 0, skipped: 0, failed: 0 });
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("freezes the complete email before sending and reuses exact bytes for an uncertain retry", async () => {
    const job = makeJob();
    mocks.claim.mockResolvedValueOnce({ data: [job], error: null });
    mocks.send.mockRejectedValueOnce(new Error("uncertain network result"));
    await expect(processPortalMailQueue()).resolves.toMatchObject({ sent: 0, failed: 1 });
    expect(mocks.write.mock.invocationCallOrder[0]).toBeLessThan(mocks.send.mock.invocationCallOrder[0]);
    expect(job.payload.frozenEmail).toMatch(/^encrypted:/);
    mocks.claim.mockResolvedValueOnce({ data: [{ ...job, attemptCount: 2 }], error: null });
    mocks.render.mockImplementation(() => { throw new Error("template changed after initial attempt"); });
    await expect(processPortalMailQueue()).resolves.toMatchObject({ sent: 1, failed: 0 });
    expect(mocks.send.mock.calls[0][0]).toEqual(mocks.send.mock.calls[1][0]);
    expect(mocks.send.mock.calls[0][0].idempotencyKey).toBe("portal-mail/job");
    expect(mocks.write.mock.calls.at(-1)?.[0].payload).not.toHaveProperty("frozenEmail");
  });
  it("does not send after losing the worker lease while saving the immutable snapshot", async () => {
    mocks.finish.mockResolvedValueOnce({ data: null, error: null });
    await expect(deliverPortalMail(makeJob(), "worker")).rejects.toThrow("portal_mail_snapshot_not_saved");
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("does not count a send as completed when its acknowledgement loses the lease", async () => {
    mocks.claim.mockResolvedValue({ data: [makeJob()], error: null });
    mocks.finish.mockResolvedValueOnce({ data: { id: "job" }, error: null })
      .mockResolvedValueOnce({ data: { id: "job" }, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    await expect(processPortalMailQueue()).resolves.toMatchObject({ sent: 0, failed: 1 });
    expect(mocks.send).toHaveBeenCalledOnce();
  });
  it("does not send a frozen retry after its lease expired, was reassigned or completed", async () => {
    const job = makeJob();
    await deliverPortalMail(job, "original-worker");
    const frozen = job.payload.frozenEmail;
    mocks.send.mockClear();
    mocks.write.mockClear();
    mocks.predicates.length = 0;
    // The conditional update matched no still-owned, PROCESSING, unexpired row.
    mocks.finish.mockResolvedValueOnce({ data: null, error: null });
    await expect(deliverPortalMail({ ...job, attemptCount: 2 }, "original-worker")).rejects.toThrow("portal_mail_lease_lost");
    expect(mocks.send).not.toHaveBeenCalled();
    expect(job.payload.frozenEmail).toBe(frozen);
    expect(mocks.write).toHaveBeenCalledOnce();
    expect(mocks.write.mock.calls[0][0]).not.toHaveProperty("payload");
    expect(mocks.predicates[0]).toEqual(expect.arrayContaining([
      ["id", "eq", "job"], ["organizationId", "eq", "org"], ["status", "eq", "PROCESSING"],
      ["claimedBy", "eq", "original-worker"], ["leaseExpiresAt", "gt", expect.any(String)],
    ]));
  });
  it("does not send a new snapshot when the final lease renewal fails", async () => {
    mocks.finish.mockResolvedValueOnce({ data: { id: "job" }, error: null })
      .mockResolvedValueOnce({ data: null, error: { code: "unavailable" } });
    await expect(deliverPortalMail(makeJob(), "worker")).rejects.toThrow("portal_mail_lease_lost");
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("skips deleted or no longer eligible source/recipient without a provider call", async () => {
    mocks.context.mockResolvedValue(null);
    mocks.claim.mockResolvedValue({ data: [makeJob()], error: null });
    await expect(processPortalMailQueue()).resolves.toMatchObject({ skipped: 1, sent: 0, failed: 0 });
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.write).toHaveBeenCalledWith(expect.objectContaining({ status: "COMPLETED", lastError: "recipient_or_source_no_longer_eligible" }));
  });
  it("never redirects a frozen payload to a newly changed email address", async () => {
    const job = makeJob();
    await deliverPortalMail(job, "worker");
    mocks.send.mockClear();
    mocks.context.mockResolvedValue({ email: "new@example.invalid", kind: "message_received", path: "/mina-sidor/meddelanden" });
    await expect(deliverPortalMail(job, "worker")).resolves.toBe("skipped");
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("never sends a frozen snapshot with a different job key", async () => {
    const job = makeJob();
    job.payload.frozenEmail = 'encrypted:{"to":"recipient@example.invalid","idempotencyKey":"portal-mail/other"}';
    await expect(deliverPortalMail(job, "worker")).rejects.toThrow("portal_mail_snapshot_mismatch");
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("stops retries before the provider idempotency window expires", async () => {
    const job = makeJob();
    job.attemptCount = 2;
    job.payload.firstAttemptAt = new Date(Date.now() - 23 * 3_600_000).toISOString();
    mocks.claim.mockResolvedValue({ data: [job], error: null });
    await expect(processPortalMailQueue()).resolves.toMatchObject({ sent: 0, failed: 1 });
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.write).toHaveBeenCalledWith(expect.objectContaining({ status: "DEAD_LETTER", lastError: "retry_window_expired" }));
  });
});

describe("Resend provider outcomes", () => {
  it("retains the provider acknowledgement without calling it delivered", async () => {
    mocks.claim.mockResolvedValue({ data: [makeJob()], error: null });
    mocks.send.mockResolvedValueOnce("00000000-0000-4000-8000-000000000001");
    await processPortalMailQueue();
    expect(mocks.write.mock.calls.at(-1)?.[0].payload).toMatchObject({
      providerId: "00000000-0000-4000-8000-000000000001", providerStatus: "accepted",
    });
  });
  it.each([
    ["permanent", "DEAD_LETTER"], ["unknown", "DEAD_LETTER"], ["temporary", "FAILED"],
  ])("separates %s outcomes", async (failure, status) => {
    mocks.claim.mockResolvedValue({ data: [makeJob()], error: null });
    mocks.send.mockRejectedValueOnce(Object.assign(new Error("provider"), { deliveryFailure: failure }));
    await processPortalMailQueue();
    expect(mocks.write.mock.calls.at(-1)?.[0]).toMatchObject({ status, lastError: "email_delivery_" + failure });
  });
});

it("binds the original offer acknowledgement to its normalized mailbox without retaining the address", async () => {
  const job = makeJob();
  job.eventType = "portal.mail.notification";
  job.payload.kind = "offer_sent";
  mocks.claim.mockResolvedValue({ data: [job], error: null });
  mocks.send.mockResolvedValueOnce("00000000-0000-4000-8000-000000000001");
  await processPortalMailQueue();
  const receipt = mocks.write.mock.calls.at(-1)?.[0].payload;
  expect(receipt.offerMailbox).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.stringify(receipt)).not.toContain("recipient@example.invalid");
});
