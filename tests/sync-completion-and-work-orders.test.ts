import { expect, it, vi } from "vitest";
import { finishIntegrationSyncJob } from "@/lib/repositories/integration-records";
import { canCreateWorkOrderForRequest } from "@/lib/work-order-eligibility";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from }) }));

it.each(["FAILED", "COMPLETED_WITH_ERRORS", "COMPLETED"])(
  "advances the successful sync timestamp only for clean completion (%s)",
  async (status) => {
    from.mockReset();
    const query = {
      update: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      or: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: { status } }),
    };
    from.mockReturnValue(query);
    await finishIntegrationSyncJob({ organizationId: "org", connectionId: "connection", jobId: "job", values: { status } });
    expect(from.mock.calls.map(([table]) => table)).toEqual(status === "COMPLETED"
      ? ["IntegrationSyncJob", "IntegrationConnection"] : ["IntegrationSyncJob"]);
    expect(query.eq).toHaveBeenCalledWith("connectionId", "connection");
    expect(query.eq).toHaveBeenCalledWith("managed", false);
    expect(query.in).toHaveBeenCalledWith("status", ["PENDING", "RUNNING"]);
    if (status === "COMPLETED") {
      const finishedAt = query.update.mock.calls[0][0].finishedAt;
      expect(query.or).toHaveBeenCalledWith(`lastSyncAt.is.null,lastSyncAt.lt.${finishedAt}`);
    } else {
      expect(query.or).not.toHaveBeenCalled();
    }
  },
);

it("permits a new order after historical orders but blocks active orders and closed requests", () => {
  expect(canCreateWorkOrderForRequest("IN_PROGRESS", [{ status: "CANCELLED" }, { status: "INVOICED" }])).toBe(true);
  expect(canCreateWorkOrderForRequest("IN_PROGRESS", [{ status: "BOOKED" }])).toBe(false);
  expect(canCreateWorkOrderForRequest("CLOSED", [])).toBe(false);
});
