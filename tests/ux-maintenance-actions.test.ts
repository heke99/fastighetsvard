import { beforeEach, describe, expect, it, vi } from "vitest";
import { getCurrentUser, requirePermission, requireStaff, type CurrentUser } from "@/lib/auth";
import { changeMaintenanceStatus, changeWorkOrderStatus } from "@/lib/services/maintenance";
import { contractorWorkOrderAction } from "@/app/entreprenor/actions";
import { updateMaintenanceStatusAction } from "@/app/admin/felanmalan/status-actions";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: vi.fn(), requirePermission: vi.fn(), requireStaff: vi.fn() }));
vi.mock("@/lib/services/maintenance", () => ({ changeMaintenanceStatus: vi.fn(), changeWorkOrderStatus: vi.fn() }));

const actor: CurrentUser = { id: "worker", email: "worker@example.test", organizationId: "org", personId: null, supplierId: "own-supplier", permissions: ["maintenance:update"], roleSlugs: ["contractor"], roleNames: [], person: null };
const form = (values: Record<string, string | undefined>) => { const data = new FormData(); Object.entries(values).forEach(([key, value]) => { if (value !== undefined) data.set(key, value); }); return data; };
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCurrentUser).mockResolvedValue(actor);
  vi.mocked(requirePermission).mockResolvedValue(actor);
  vi.mocked(requireStaff).mockResolvedValue(actor);
  vi.mocked(changeMaintenanceStatus).mockResolvedValue({});
  vi.mocked(changeWorkOrderStatus).mockResolvedValue({});
});

describe("contractor status form", () => {
  it("binds the mutation to the session supplier and submitted previous state", async () => {
    const state = await contractorWorkOrderAction({ status: "idle" }, form({ workOrderId: "work", expectedStatus: "OFFERED", toStatus: "ACCEPTED", supplierId: "foreign-supplier" }));
    expect(state.status).toBe("success");
    expect(changeWorkOrderStatus).toHaveBeenCalledWith("org", "work", "ACCEPTED", expect.objectContaining({ supplierId: "own-supplier", actorUserId: "worker", expectedStatus: "OFFERED" }));
  });
  it.each([{}, { expectedStatus: "invalid" }, { expectedStatus: "IN_PROGRESS", toStatus: "APPROVED" }])("rejects missing/stale request shape and staff-only transitions", async values => {
    const data = form({ workOrderId: "work", toStatus: "DONE", ...values });
    const state = await contractorWorkOrderAction({ status: "idle" }, data);
    expect(state.status).toBe("error"); expect(changeWorkOrderStatus).not.toHaveBeenCalled();
  });
  it("rejects an account with a supplier link but without the contractor role", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({ ...actor, roleSlugs: ["applicant"] });
    const state = await contractorWorkOrderAction({ status: "idle" }, form({ workOrderId: "work", expectedStatus: "OFFERED", toStatus: "ACCEPTED" }));
    expect(state.status).toBe("error"); expect(changeWorkOrderStatus).not.toHaveBeenCalled();
  });
  it("retains the actionable concurrency error from the canonical service", async () => {
    vi.mocked(changeWorkOrderStatus).mockRejectedValue(new Error("Uppgifterna har ändrats. Ladda om och försök igen."));
    const state = await contractorWorkOrderAction({ status: "idle" }, form({ workOrderId: "work", expectedStatus: "OFFERED", toStatus: "ACCEPTED" }));
    expect(state).toEqual({ status: "error", message: "Uppgifterna har ändrats. Ladda om och försök igen." });
  });
});

describe("maintenance status form", () => {
  it("requires a meaningful explanation when requesting a supplement", async () => {
    const state = await updateMaintenanceStatusAction({ status: "idle" }, form({ requestId: "request", expectedStatus: "ASSESSING", toStatus: "NEEDS_INFO", comment: " " }));
    expect(state.status).toBe("error"); expect(changeMaintenanceStatus).not.toHaveBeenCalled();
  });
  it("submits a visible comment with the actual expected state to the canonical command", async () => {
    const state = await updateMaintenanceStatusAction({ status: "idle" }, form({ requestId: "request", expectedStatus: "ASSESSING", toStatus: "NEEDS_INFO", comment: " Vilket rum gäller det? " }));
    expect(state.status).toBe("success");
    expect(requirePermission).toHaveBeenCalledWith("maintenance", "update");
    expect(changeMaintenanceStatus).toHaveBeenCalledWith("org", "request", "NEEDS_INFO", { actorUserId: "worker", expectedStatus: "ASSESSING", comment: "Vilket rum gäller det?" });
  });
  it("never calls the command for a forbidden transition or missing expected status", async () => {
    const state = await updateMaintenanceStatusAction({ status: "idle" }, form({ requestId: "request", expectedStatus: "RECEIVED", toStatus: "CLOSED" }));
    expect(state.status).toBe("error");
    const missing = await updateMaintenanceStatusAction({ status: "idle" }, form({ requestId: "request", toStatus: "CONFIRMED" }));
    expect(missing.status).toBe("error"); expect(changeMaintenanceStatus).not.toHaveBeenCalled();
  });
});
