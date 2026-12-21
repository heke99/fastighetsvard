import React from "react";
import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runInternalTransferAction } from "@/app/admin/omflyttningar/actions";
import InternalTransfersPage from "@/app/admin/omflyttningar/page";
import { listInternalTransfers, type InternalTransferCase } from "@/lib/repositories/internal-transfers";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), user: vi.fn(), staff: vi.fn(), permission: vi.fn(), revalidate: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({
  rpc(name: string, args: unknown) {
    const result = mocks.rpc(name, args);
    if (name !== "current_admin_internal_transfers") return result;
    return { retry: (enabled: boolean) => {
      expect(enabled).toBe(false);
      return { abortSignal: (signal: AbortSignal) => {
        expect(signal).toBeInstanceOf(AbortSignal);
        return result;
      } };
    } };
  },
}) }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user, requireStaff: mocks.staff, requirePermission: mocks.permission }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error("redirect:" + path); } }));

const user = { id: "handler", organizationId: "org", permissions: ["contracts:read", "contracts:update", "terminations:read"] };
const operationId = randomUUID();
const initialCase: InternalTransferCase = {
  id: "transfer", status: "PENDING", version: 1, createdAt: "2026-11-30T12:00:00",
  oldContractId: null, approvedEndDate: null, terminationId: null, responsibleUserId: null, responsibleName: null,
  newContract: { id: "new", contractNumber: "NEW-123", status: "SENT_FOR_SIGNING", startDate: "2027-04-01T00:00:00", address: "Nya gatan 1" },
  oldContract: null,
  oldContractOptions: [{ id: "old", contractNumber: "OLD-123", address: "Gamla gatan 1", noticePeriodMonths: 3, earliestEndDate: "2027-03-31" }],
};
const plannedCase: InternalTransferCase = {
  ...initialCase, version: 3, oldContractId: "old", approvedEndDate: "2027-03-31T00:00:00", responsibleUserId: "handler",
  oldContract: { id: "old", contractNumber: "OLD-123", status: "ACTIVE", startDate: "2026-01-01T00:00:00", address: "Gamla gatan 1" },
};
function form(intent = "confirm", values: Record<string, string> = {}) {
  const data = new FormData();
  Object.entries({ id: "transfer", intent, version: "3", idempotencyKey: operationId,
    oldContractId: "old", approvedEndDate: "2027-03-31", confirm: "1", ...values }).forEach(([key, value]) => data.set(key, value));
  return data;
}
function receipt(status = "CONFIRMED") {
  return { caseId: "transfer", status, version: 4, responsibleUserId: "handler", oldContractId: "old", newContractId: "new",
    terminationId: status === "CONFIRMED" ? "termination" : null, approvedEndDate: "2027-03-31T00:00:00" };
}
async function page(item: InternalTransferCase) {
  mocks.rpc.mockResolvedValue({ data: { items: [item], total: 1 }, error: null });
  return renderToStaticMarkup(await InternalTransfersPage({ searchParams: Promise.resolve({}) }));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("React", React);
  mocks.user.mockResolvedValue(user);
  mocks.permission.mockResolvedValue(user);
  mocks.staff.mockResolvedValue(user);
});
afterEach(() => vi.unstubAllGlobals());

describe("FAD-196 handler command", () => {
  it("rejects unauthorized staff before contacting the RPC", async () => {
    mocks.staff.mockRejectedValue(new Error("forbidden"));
    expect(await runInternalTransferAction({ status: "idle" }, form())).toMatchObject({ status: "error" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it.each(["2027-02-30", "2027-03-31T00:00:00Z", "invalid"])("rejects a malformed calendar date %s", async date => {
    expect(await runInternalTransferAction({ status: "idle" }, form("plan", { approvedEndDate: date }))).toMatchObject({ status: "error" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("requires explicit confirmation and a selected old contract", async () => {
    for (const data of [form("confirm", { confirm: "" }), form("plan", { oldContractId: "" })]) {
      expect(await runInternalTransferAction({ status: "idle" }, data)).toMatchObject({ status: "error" });
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("sends the saved plan and acknowledges only a complete confirmed receipt", async () => {
    mocks.rpc.mockResolvedValue({ data: receipt(), error: null });
    expect(await runInternalTransferAction({ status: "idle" }, form())).toMatchObject({ status: "success" });
    expect(mocks.rpc).toHaveBeenCalledWith("run_admin_internal_transfer", {
      p_case_id: "transfer", p_intent: "confirm", p_expected_version: 3, p_old_contract_id: "old",
      p_approved_end_date: "2027-03-31", p_reason: null, p_idempotency_key: operationId,
    });
    expect(mocks.revalidate).toHaveBeenCalledWith("/admin/omflyttningar");
  });
  it("checks returned case, handler, old contract, date and durable termination identity", async () => {
    for (const invalid of [null, { ...receipt(), caseId: "other" }, { ...receipt(), status: "PENDING" },
      { ...receipt(), responsibleUserId: "other" }, { ...receipt(), oldContractId: "other" },
      { ...receipt(), approvedEndDate: "2027-04-30" }, { ...receipt(), terminationId: "" }]) {
      mocks.rpc.mockResolvedValue({ data: invalid, error: null });
      expect(await runInternalTransferAction({ status: "idle" }, form())).toMatchObject({ status: "error" });
    }
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it("does not report that saving a plan has created a termination", async () => {
    mocks.rpc.mockResolvedValue({ data: receipt("PENDING"), error: null });
    expect(await runInternalTransferAction({ status: "idle" }, form("plan"))).toMatchObject({
      status: "success", message: "Samordningsplanen är sparad. Ingen uppsägning har skapats.",
    });
  });
  it("keeps new-contract and stale-plan failures recoverable", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "new_contract_not_active" } });
    expect(await runInternalTransferAction({ status: "idle" }, form())).toMatchObject({ status: "error", message: expect.stringContaining("signerat och aktiverat") });
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "transfer_plan_changed" } });
    expect(await runInternalTransferAction({ status: "idle" }, form())).toMatchObject({ status: "error", message: expect.stringContaining("planen har ändrats") });
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
});

describe("FAD-196 rendered handler states", () => {
  it("requires ownership and explicit old-lease selection in an unplanned case", async () => {
    const unassigned = await page(initialCase);
    expect(unassigned).toContain("Ta ansvar för ärendet");
    expect(unassigned).toContain("Väljs av handläggaren");
    expect(unassigned).not.toContain('name="oldContractId"');
    const owned = await page({ ...initialCase, responsibleUserId: "handler", version: 2 });
    expect(owned).toContain("Gammalt avtal som ska avslutas");
    expect(owned).toContain("Spara samordningsplan");
    expect(owned).toContain('<option value="" selected="">Välj avtal</option>');
    expect(owned).not.toContain("Bekräfta samordning</button>");
  });
  it("shows confirmation only after both a saved plan and canonical activation", async () => {
    expect(await page(plannedCase)).not.toContain("Bekräfta samordning</button>");
    const activated = await page({ ...plannedCase, newContract: { ...plannedCase.newContract, status: "ACTIVE" } });
    expect(activated).toContain("Bekräfta samordning</button>");
    expect(activated).toContain("Jag bekräftar samordningen enligt den sparade planen.");
    expect(activated).toContain('name="oldContractId" value="old"');
    const confirmed = await page({ ...plannedCase, status: "CONFIRMED", terminationId: "termination" });
    expect(confirmed).toContain("Samordning bekräftad");
    expect(confirmed).toContain("Bekräftat slutdatum");
    expect(confirmed).not.toContain("Bekräfta samordning</button>");
  });
  it("does not render mutation controls for a read-only role or another handler", async () => {
    mocks.user.mockResolvedValue({ ...user, permissions: ["contracts:read"] });
    const readonly = await page({ ...plannedCase, newContract: { ...plannedCase.newContract, status: "ACTIVE" } });
    expect(readonly).not.toContain("<form");
    mocks.user.mockResolvedValue(user);
    const other = await page({ ...plannedCase, responsibleUserId: "other", newContract: { ...plannedCase.newContract, status: "ACTIVE" } });
    expect(other).toContain("Ta över ansvaret");
    expect(other).not.toContain("Bekräfta samordning</button>");
  });
  it("rejects a missing read receipt instead of displaying an empty success state", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    await expect(listInternalTransfers(1, 50)).rejects.toThrow("uppgifter kunde inte bekräftas");
    expect(mocks.rpc).toHaveBeenCalledWith("current_admin_internal_transfers", { p_offset: 0, p_limit: 50 });
  });
});

describe("F78 transfer read recovery", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([[503, ""], [500, "57014"], [504, "PGRST003"], [0, ""]] as const)(
    "retries only the read after a committed transfer (%i, %s)", async (status, code) => {
      const confirmed = { ...plannedCase, status: "CONFIRMED", terminationId: "termination" };
      mocks.rpc.mockResolvedValueOnce({ data: receipt(), error: null })
        .mockResolvedValueOnce({ status, error: { code, message: "private details" } })
        .mockResolvedValueOnce({ data: { items: [confirmed], total: 1 }, error: null });
      expect(await runInternalTransferAction({ status: "idle" }, form())).toMatchObject({ status: "success" });
      const read = listInternalTransfers(2, 25);
      await vi.advanceTimersByTimeAsync(150);
      expect(await read).toEqual({ items: [confirmed], total: 1 });
      expect(mocks.rpc.mock.calls.slice(1)).toEqual(Array(2).fill([
        "current_admin_internal_transfers", { p_offset: 25, p_limit: 25 },
      ]));
      expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("private details");
    }
  );

  it("stops after two failed reads and never returns an empty receipt", async () => {
    mocks.rpc.mockResolvedValue({ status: 502, error: { code: "", message: "Bad Gateway" } });
    const check = expect(listInternalTransfers(1, 50)).rejects.toThrow("kunde inte hämtas");
    await vi.advanceTimersByTimeAsync(500);
    await check;
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
  });

  it.each([[401, "PGRST301"], [403, "42501"], [409, "PT409"], [400, "22023"]] as const)(
    "does not retry rejected reads (%i, %s)", async (status, code) => {
      mocks.rpc.mockResolvedValue({ status, error: { code, message: "denied" } });
      await expect(listInternalTransfers(1, 50)).rejects.toThrow("kunde inte hämtas");
      expect(mocks.rpc).toHaveBeenCalledOnce();
    }
  );
});
