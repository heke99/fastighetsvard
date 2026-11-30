import { expect, it, vi } from "vitest";
import { deliverMaintenanceMail, processMaintenanceMailQueue } from "@/lib/services/maintenance-mail";

const { claim, finish, notificationContext, sendAlert, finishResult } = vi.hoisted(() => ({
  claim: vi.fn(),
  finish: vi.fn(),
  notificationContext: vi.fn(),
  sendAlert: vi.fn(),
  finishResult: vi.fn(async () => ({ data: { id: "job" } as { id: string } | null, error: null })),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: claim,
    from: () => ({
      update: (values: unknown) => {
        finish(values);
        const query = { eq: () => query, select: () => query, maybeSingle: finishResult };
        return query;
      },
    }),
  }),
}));

vi.mock("@/lib/repositories/maintenance-notifications", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/repositories/maintenance-notifications")>(),
  getMaintenanceNotificationContext: notificationContext,
}));
vi.mock("@/lib/email", () => ({
  renderMaintenanceInternalAlertEmail: (to:string,input:Record<string,unknown>,idempotencyKey:string) => ({to,subject:"Test",text:JSON.stringify(input),idempotencyKey}),
  renderMaintenanceReceiptEmail: (to:string,input:Record<string,unknown>,idempotencyKey:string) => ({to,subject:"Test",text:JSON.stringify(input),idempotencyKey}),
  sendEmail: sendAlert,
}));
vi.mock("@/lib/crypto", () => ({encryptSecret:(s:string)=>s,decryptSecret:(s:string)=>s}));
vi.mock("@/lib/branding", () => ({ getBranding: () => ({ faultReportEmail: "drift@example.test" }) }));

it.each([
  ["070 123 45 67", "070 123 45 67"],
  ["   ", "070 876 54 32"],
  [null, "070 876 54 32"],
])("uses the request contact phone with profile fallback (%s)", async (contactPhone, expected) => {
  notificationContext.mockResolvedValueOnce({
    contactPhone,
    person: { firstName: "Test", lastName: "Person", phone: "070 876 54 32" },
    unit: null,
    property: { address: "Testgatan 1", city: "Linköping" },
  });

  await deliverMaintenanceMail({
    id: "job", organizationId: "organization", aggregateId: "request",
    eventType: "maintenance.mail.internal", recipient: null, attemptCount: 1,
    createdAt: "2026-11-27T10:00:00Z",
  }, "worker");

  expect(sendAlert).toHaveBeenLastCalledWith(expect.objectContaining({
    to:"drift@example.test",idempotencyKey:"maintenance-mail/job",
  }));
  expect(JSON.parse(sendAlert.mock.calls.at(-1)![0].text)).toMatchObject({reporterPhone:expected,location:"Gemensamt utrymme · Testgatan 1, Linköping"});
});

it("retries a temporary failure with the same provider idempotency key", async () => {
  const job = {
    id: "retry-job", organizationId: "organization", aggregateId: "request",
    eventType: "maintenance.mail.internal", recipient: null, attemptCount: 1,
    createdAt: new Date().toISOString(),
  };
  claim.mockResolvedValueOnce({ data: [job] }).mockImplementationOnce(async () => {
    const snapshot=finish.mock.calls.map(([v])=>v).filter(v=>v.payload?.frozenEmail).at(-1)?.payload;
    return {data:[{...job,attemptCount:2,payload:snapshot}]};
  });
  notificationContext.mockResolvedValueOnce({ title:"Original" });
  sendAlert.mockRejectedValueOnce(new Error("temporary outage")).mockResolvedValueOnce(undefined);

  await expect(processMaintenanceMailQueue()).resolves.toEqual({ sent: 0, failed: 1 });
  expect(finish).toHaveBeenLastCalledWith(expect.objectContaining({ status: "FAILED" }));
  await expect(processMaintenanceMailQueue()).resolves.toEqual({ sent: 1, failed: 0 });
  expect(finish).toHaveBeenLastCalledWith(expect.objectContaining({ status: "COMPLETED" }));
  const sent=sendAlert.mock.calls.slice(-2).map(call=>call[0]);
  expect(sent[0].idempotencyKey).toBe("maintenance-mail/retry-job");
  expect(sent[1]).toEqual(sent[0]);
});


it("does not report a sent job as completed if its worker lease was lost before acknowledgement", async () => {
  const job = { id: "lost-lease", organizationId: "organization", aggregateId: "request", eventType: "maintenance.mail.internal", recipient: null, attemptCount: 1, createdAt: new Date().toISOString() };
  claim.mockResolvedValueOnce({ data: [job] });
  notificationContext.mockResolvedValueOnce({ title: "Test" });
  sendAlert.mockResolvedValueOnce(undefined);
  finishResult.mockResolvedValueOnce({ data: { id: job.id }, error: null }).mockResolvedValueOnce({ data: null, error: null });
  await expect(processMaintenanceMailQueue()).resolves.toEqual({ sent: 0, failed: 1 });
});

it("uses the first delivery attempt rather than an old queue date for the retry window", async () => {
  const job = {
    id: "queue-delay", organizationId: "organization", aggregateId: "request",
    eventType: "maintenance.mail.internal", recipient: null, attemptCount: 1,
    createdAt: new Date(Date.now() - 48 * 3_600_000).toISOString(),
  };
  claim.mockResolvedValueOnce({ data: [job] });
  notificationContext.mockResolvedValueOnce({ title: "Fördröjt ärende" });
  sendAlert.mockRejectedValueOnce(new Error("temporary outage"));
  await expect(processMaintenanceMailQueue()).resolves.toEqual({ sent: 0, failed: 1 });
  expect(finish).toHaveBeenLastCalledWith(expect.objectContaining({ status: "FAILED" }));

  const snapshot = finish.mock.calls.map(([values]) => values.payload)
    .filter((payload) => payload?.frozenEmail).at(-1);
  expect(Date.parse(snapshot.firstAttemptAt)).toBeGreaterThan(Date.parse(job.createdAt));
  claim.mockResolvedValueOnce({ data: [{ ...job, attemptCount: 2, payload: snapshot }] });
  await expect(processMaintenanceMailQueue()).resolves.toEqual({ sent: 1, failed: 0 });

  const previousSendCount = sendAlert.mock.calls.length;
  claim.mockResolvedValueOnce({ data: [{ ...job, attemptCount: 2, payload: { ...snapshot, firstAttemptAt: job.createdAt } }] });
  await expect(processMaintenanceMailQueue()).resolves.toEqual({ sent: 0, failed: 1 });
  expect(finish).toHaveBeenLastCalledWith(expect.objectContaining({ status: "DEAD_LETTER", lastError: "retry_window_expired" }));
  expect(sendAlert).toHaveBeenCalledTimes(previousSendCount);
});

it("FAD-060: whitespace-only phone fields do not suppress a valid guest fallback",async()=>{notificationContext.mockResolvedValueOnce({contactPhone:"  ",person:null,guest:{name:"Guest",phone:" 0701234567 ",email:"guest@example.invalid"},unit:null,property:null});await deliverMaintenanceMail({id:"guest-fallback",organizationId:"organization",aggregateId:"request",eventType:"maintenance.mail.internal",recipient:null,attemptCount:1,createdAt:"2026-11-27T10:00:00Z"},"worker");expect(JSON.parse(sendAlert.mock.calls.at(-1)![0].text)).toMatchObject({reporterPhone:"0701234567"});});
