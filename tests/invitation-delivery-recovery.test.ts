import { beforeEach, expect, it, vi } from "vitest";
import { createInvitation } from "@/lib/services/tenants";

const mocks = vi.hoisted(() => ({ prepare: vi.fn(), send: vi.fn(), confirm: vi.fn() }));
vi.mock("@/lib/repositories/tenant-import-records", () => ({
  prepareInvitationDelivery: mocks.prepare, confirmInvitationDelivery: mocks.confirm,
}));
vi.mock("@/lib/email", () => ({ sendInvitationEmail: mocks.send }));
vi.mock("@/lib/app-url", () => ({ getAppUrl: () => "https://app.example.test" }));
vi.mock("@/lib/supabase/env", () => ({ getSupabaseSecretKey: () => "test-key" }));

beforeEach(() => { vi.resetAllMocks(); });

it("retries the same invitation after provider or confirmation uncertainty", async () => {
  const id = "ae294f2c-18a4-4e70-865c-b48ec7ef0810";
  const pending = { id, email: "person@example.test", appOrigin: "https://original.example.test", confirmed: false };
  mocks.prepare.mockResolvedValue(pending);
  mocks.send.mockRejectedValueOnce(new Error("provider unavailable")).mockResolvedValue(undefined);
  mocks.confirm.mockRejectedValueOnce(new Error("confirmation reply unavailable")).mockResolvedValue(undefined);
  const deliver = () => createInvitation("org", "person", "actor", id);
  await expect(deliver()).rejects.toThrow("provider unavailable");
  expect(mocks.confirm).not.toHaveBeenCalled();
  await expect(deliver()).rejects.toThrow("confirmation reply unavailable");
  await deliver();

  const [firstCall] = mocks.send.mock.calls;
  expect(firstCall).toEqual([pending.email, expect.stringMatching(/^https:\/\/original\.example\.test\/aktivera\/[0-9a-f]{64}$/), `tenant-invitation/${id}`]);
  expect(mocks.send.mock.calls).toEqual([firstCall, firstCall, firstCall]);
  expect(mocks.confirm.mock.calls[0]).toEqual(mocks.confirm.mock.calls[1]);

  mocks.prepare.mockResolvedValue({ ...pending, confirmed: true });
  await deliver();
  expect(mocks.send).toHaveBeenCalledTimes(3);
  expect(mocks.confirm).toHaveBeenCalledTimes(2);
});

it("K49 keeps historical acceptance separate from a revoked invitation", async () => {
  mocks.prepare.mockResolvedValue({id:"old",email:"person@example.invalid",confirmed:true,
    invitation:{revokedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60_000).toISOString()}});
  expect(await createInvitation("org","person","actor","old")).toContain("återkallad");
  expect(mocks.send).not.toHaveBeenCalled();
  expect(mocks.confirm).not.toHaveBeenCalled();
});
