import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { simulateTrial } from "@/app/admin/meddelanden/prov/actions";

const mocks = vi.hoisted(() => ({ actor: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.actor }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.rpc }) }));

const actor = { id: "staff", organizationId: "org", supplierId: null, roleSlugs: ["superadmin"], permissions: ["*"] };
const row = { id: "p", name: "Test", email: "one@example.invalid", optional: true, portal: true, homes: [], imports: ["job"] };
const request = {
  draft: { subject: "Rubrik", body: "Test", channel: "email" as const },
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
