import { beforeEach, expect, it, vi } from "vitest";
import { deliverMaintenanceMail } from "@/lib/services/maintenance-mail";

const mocks = vi.hoisted(() => ({
  send: vi.fn(), from: vi.fn(), frozen: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/crypto", () => ({ encryptSecret: (value: string) => value, decryptSecret: (value: string) => value }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: mocks.from }) }));
vi.mock("@/lib/email", async (original) => ({
  ...await original<typeof import("@/lib/email")>(),
  sendEmail: mocks.send,
}));

const recipient = "guest@example.invalid";
const job = {
  id: "job", organizationId: "org", aggregateId: "reply", eventType: "maintenance.mail.guest_reply" as const,
  recipient, attemptCount: 1, createdAt: new Date().toISOString(),
};

let contact: string;
beforeEach(() => {
  contact = recipient;
  vi.resetAllMocks();
  mocks.from.mockImplementation(table => {
    const values = table === "MaintenanceComment" ? { requestId: "case", body: "Underhåll <imorgon>" }
      : table === "MaintenanceRequest" ? { requestNumber: 71, personId: null }
      : table === "PublicIntake" ? { email: contact } : { id: "job" };
    const chain = {
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), gt: vi.fn().mockReturnThis(),
      update: vi.fn(values => { mocks.frozen(values); return chain; }),
      maybeSingle: vi.fn().mockResolvedValue({ data: values, error: null }),
    };
    return chain;
  });
});

it("freezes a guest reply before sending and repeats exactly the same input after a lost provider response", async () => {
  const first = { ...job };
  mocks.send.mockRejectedValueOnce(new Error("Response lost")).mockResolvedValueOnce(undefined);
  await expect(deliverMaintenanceMail(first, "worker-one")).rejects.toThrow("Response lost");
  const payload = mocks.frozen.mock.calls.find(([value]) => value.payload)?.[0].payload;
  await expect(deliverMaintenanceMail({ ...job, attemptCount: 2, payload }, "worker-two")).resolves.toBeUndefined();
  const input = mocks.send.mock.calls[0][0];
  expect(input).toEqual(mocks.send.mock.calls[1][0]);
  expect(input).toMatchObject({ to: recipient, idempotencyKey: "maintenance-mail/job", requireProvider: true });
  expect(input.text).toContain("Underhåll <imorgon>");
  expect(input.html).toContain("Underhåll &lt;imorgon&gt;");
  expect(input.html).not.toContain("Underhåll <imorgon>");
});

it("does not deliver a frozen reply after the guest address changes", async () => {
  const payload = {
    firstAttemptAt: new Date().toISOString(),
    frozenEmail: JSON.stringify({ to: recipient, idempotencyKey: "maintenance-mail/job" }),
  };
  contact = "different@example.invalid";
  await expect(deliverMaintenanceMail({ ...job, attemptCount: 2, payload }, "worker")).rejects.toThrow("maintenance_recipient_changed");
  expect(mocks.send).not.toHaveBeenCalled();
});
