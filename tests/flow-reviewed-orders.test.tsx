import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TerminateContractForm } from "@/app/(portal)/mina-sidor/avtal/[id]/forms";
import { WorkOrderActions } from "@/components/admin/WorkOrderActions";
import { changeWorkOrderStatusCommand } from "@/lib/repositories/maintenance-operations";
import { renderMaintenanceStatusEmail } from "@/lib/email";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));
vi.mock("@/app/(portal)/mina-sidor/avtal/[id]/actions", () => ({}));
beforeEach(() => {
  vi.stubGlobal("React", React);
  rpc.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

it("F27 limits move-out to the reviewed fixed contract period", () => {
  const view = renderToStaticMarkup(<TerminateContractForm contractId="c" idempotencyKey="k"
    earliestEndDate="2027-03-31" fixedEndDate="2027-06-30" />);
  expect(view).toMatch(/name="moveOutDate"|id="moveOutDate"/);
  expect(view).toContain('max="2027-06-30"');
  expect(view).toContain('min="2027-03-31"');
});

it.each(["APPROVED", "IN_PROGRESS", "CANCELLED"] as const)("F49/F50 %s requires the rendered order version", async toStatus => {
  const expectedStatus = toStatus === "APPROVED" ? "DONE" as const : "BOOKED" as const;
  const expectedScheduledAt = expectedStatus === "BOOKED" ? "2027-01-02T11:00:00Z" : undefined;
  const view = renderToStaticMarkup(<WorkOrderActions id="order" status={expectedStatus}
    reviewVersion={4} scheduledAt={expectedScheduledAt} action={async () => ({ status: "idle" as const })} />);
  expect(view).toMatch(/name="expectedReviewVersion"[^>]*value="4"/);
  const input = { organizationId: "org", workOrderId: "order", expectedStatus, toStatus, expectedScheduledAt };
  await expect(changeWorkOrderStatusCommand(input)).rejects.toThrow("ändrats");
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValueOnce({ data: { id: "order", status: toStatus } });
  await changeWorkOrderStatusCommand({ ...input, expectedReviewVersion: 4 });
  expect(rpc).toHaveBeenCalledWith("change_work_order_status", expect.objectContaining({
    p_expected_scheduled_at: expectedScheduledAt ?? null, p_expected_review_version: 4,
    p_expected_status: expectedStatus, p_to_status: toStatus,
  }));
});

it.each([true, false])("F51 the rebooking message carries both times in its body, guest %s", guest => {
  const scheduleChange = "Tidigare tid 2027-01-01 09:00. Ny tid 2027-01-02 10:00 (svensk tid).";
  const mail = renderMaintenanceStatusEmail("tenant@example.invalid", {
    requestId: "m", requestNumber: "123", title: "Test", description: "Test", category: "VVS", guest,
    status: "Ändrad besökstid", scheduleChange, isEmergency: false,
  });
  expect(mail.text).toContain(scheduleChange);
  expect(mail.html).toContain(scheduleChange);
  expect(mail.subject).not.toContain("09:00");
});
