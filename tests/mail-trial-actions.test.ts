import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { controlTrial, simulateTrial } from "@/app/admin/meddelanden/prov/actions";

const mocks = vi.hoisted(() => ({ actor: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.actor }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.rpc }) }));

const actor = { id: "staff", organizationId: "org", supplierId: null, roleSlugs: ["superadmin"], permissions: ["*"] };
const row = { id: "p", name: "Test", email: "one@example.invalid", optional: true, portal: true, homes: [], imports: ["job"] };
const request = {
  draft: { subject: "Rubrik", body: "Test", channel: "email" as const },
  audienceKey: createHash("sha256").update(JSON.stringify([row])).digest("hex"),
  person: row.id, ids: [row.id], search: "", filter: "all", snapshot: null,
};
beforeEach(() => {
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("FADDEBO_DIRECT_MAIL_TRIAL", "true");
  vi.stubEnv("FADDEBO_GROUP_MAIL_TRIAL", "false");
  mocks.actor.mockResolvedValue(actor);
  mocks.rpc.mockResolvedValue({ data: [row] });
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

describe("mail trial server actions", () => {
  it("binds the actor, organization and direct recipient and never writes to the outbox", async () => {
    const preview = await simulateTrial(request);
    expect(preview).toMatchObject({ email: 1, portal: 0, confirmed: false });
    expect(mocks.rpc).toHaveBeenCalledWith("read_mail_trial_audience", { p_org: "org", p_actor: "staff", p_person: "p" });
    const approval = { ...request, snapshot: preview!.snapshot };
    expect(await simulateTrial(approval)).toMatchObject({ confirmed: true, email: 1, portal: 0 });
    expect(await simulateTrial(approval)).toMatchObject({ confirmed: true, email: 1, portal: 0 });
    expect(mocks.rpc.mock.calls.every(([method]) => method === "read_mail_trial_audience")).toBe(true);
    expect(await simulateTrial({ ...approval, ids: ["other"] })).toBeNull();
    expect(await simulateTrial({ ...approval, person: null })).toBeNull();
    expect(await simulateTrial({ ...approval, search: "hidden" })).toBeNull();
  });
  it("does not review a new address under the identity currently shown on screen", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [{ ...row, email: "other@example.invalid" }] });
    expect(await simulateTrial(request)).toBeNull();
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
  it("refuses a stale confirmation after a modified mailbox, actor or server stop", async () => {
    const preview = await simulateTrial(request);
    const approval = { ...request, snapshot: preview!.snapshot };
    mocks.rpc.mockResolvedValueOnce({ data: [{ ...row, email: "changed@example.invalid" }] });
    expect(await simulateTrial(approval)).toBeNull();
    mocks.actor.mockResolvedValueOnce({ ...actor, permissions: [] });
    expect(await simulateTrial(approval)).toBeNull();
    vi.stubEnv("FADDEBO_DIRECT_MAIL_TRIAL", "false");
    vi.stubEnv("FADDEBO_GROUP_MAIL_TRIAL", "true");
    expect(await simulateTrial(approval)).toBeNull();
    expect(await simulateTrial({ ...request, person: null })).toMatchObject({ email: 1, confirmed: false });
  });
});

describe("isolated trial outbox", () => {
  it("requires the queue switch and a fresh approval before saving synthetic deliveries", async () => {
    const preview = await simulateTrial(request);
    const input = { ...request, persist: true, snapshot: preview!.snapshot };
    vi.stubEnv("FADDEBO_MAIL_TRIAL_QUEUE", "false");
    expect(await simulateTrial(input)).toBeNull();
    vi.stubEnv("FADDEBO_MAIL_TRIAL_QUEUE", "true");
    expect(await simulateTrial({ ...input, snapshot: null })).toBeNull();
    expect(await simulateTrial({ ...input, draft: { ...input.draft, body: "changed" } })).toBeNull();
    mocks.rpc.mockResolvedValueOnce({ data: [row] }).mockResolvedValueOnce({ data: { id: "batch" } });
    expect(await simulateTrial(input)).toMatchObject({ queueId: "batch" });
    expect(mocks.rpc).toHaveBeenLastCalledWith("mail_trial_command", {
      p_org: "org", p_actor: "staff", p_person: "p", p_command: "enqueue",
      p_request: { snapshot: preview!.snapshot, copies: [{ person: row, channel: "email" }] },
    });
  });
  it("only calls the simulated queue with a server-owned lease and never exposes it", async () => {
    vi.stubEnv("FADDEBO_MAIL_TRIAL_QUEUE", "true");
    const id = "00000000-0000-4000-8000-000000000001";
    mocks.rpc.mockResolvedValueOnce({ data: { id, lease: "owned", claimed: 1 } })
      .mockResolvedValueOnce({ data: { id, lease: "owned", delivered: 1 } });
    expect(await controlTrial({ batch: id, person: "p", command: "delivered" })).toEqual({ id, delivered: 1 });
    expect(mocks.rpc.mock.calls.map(([method, body]) => [method, body.p_command])).toEqual([
      ["mail_trial_command", "claim"], ["mail_trial_command", "receipt"],
    ]);
    expect(mocks.rpc.mock.calls[1][1].p_request).toEqual({ id, lease: "owned", result: "delivered" });
    vi.stubEnv("FADDEBO_DIRECT_MAIL_TRIAL", "false");
    expect(await controlTrial({ batch: id, person: "p", command: "delivered" })).toBeNull();
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
  });
});
