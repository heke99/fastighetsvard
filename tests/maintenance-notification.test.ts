import { expect, it, vi } from "vitest";
import { deliverMaintenanceMail, processMaintenanceMailQueue } from "@/lib/services/maintenance-mail";

const { claim, finish, notificationContext, sendAlert } = vi.hoisted(() => ({
  claim: vi.fn(),
  finish: vi.fn(),
  notificationContext: vi.fn(),
  sendAlert: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: claim,
    from: () => ({
      update: (values: unknown) => {
        finish(values);
        const query = { eq: () => query };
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
  sendMaintenanceInternalAlertEmail: sendAlert,
  sendMaintenanceReceiptEmail: async () => {},
}));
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
  });

  expect(sendAlert).toHaveBeenLastCalledWith("drift@example.test", expect.objectContaining({
    reporterPhone: expected,
    location: "Gemensamt utrymme · Testgatan 1, Linköping",
  }), "maintenance-mail/job");
});

it("retries a temporary failure with the same provider idempotency key", async () => {
  const job = {
    id: "retry-job", organizationId: "organization", aggregateId: "request",
    eventType: "maintenance.mail.internal", recipient: null, attemptCount: 1,
    createdAt: new Date().toISOString(),
  };
  claim.mockResolvedValueOnce({ data: [job] }).mockResolvedValueOnce({ data: [{ ...job, attemptCount: 2 }] });
  notificationContext.mockResolvedValueOnce({}).mockResolvedValueOnce({});
  sendAlert.mockRejectedValueOnce(new Error("temporary outage")).mockResolvedValueOnce(undefined);

  await expect(processMaintenanceMailQueue()).resolves.toEqual({ sent: 0, failed: 1 });
  expect(finish).toHaveBeenLastCalledWith(expect.objectContaining({ status: "FAILED" }));
  await expect(processMaintenanceMailQueue()).resolves.toEqual({ sent: 1, failed: 0 });
  expect(finish).toHaveBeenLastCalledWith(expect.objectContaining({ status: "COMPLETED" }));
  expect(sendAlert.mock.calls.slice(-2).map((call) => call[2])).toEqual([
    "maintenance-mail/retry-job", "maintenance-mail/retry-job",
  ]);
});
