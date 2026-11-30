import { describe, expect, it, vi } from "vitest";
import { resolveRecoveryAccount } from "@/lib/recovery-account";

type Auth = Parameters<typeof resolveRecoveryAccount>[0];
function fixture(linked = "target", session = "target", current = "target") {
  const getUser = vi.fn(async (token?: string) => ({ data: { user: { id: token ? linked : current } }, error: null }));
  const setSession = vi.fn(async () => ({ data: { user: { id: session } }, error: null }));
  return { auth: { getUser, setSession } as unknown as Auth, getUser, setSession };
}
const link = () => new URLSearchParams({ type: "recovery", access_token: "fixture-access", refresh_token: "fixture-refresh" });

describe("FAD-160 password recovery account binding", () => {
  it("rejects a normal existing login without an account-bound link", async () => {
    const { auth, getUser } = fixture();
    expect(await resolveRecoveryAccount(auth, new URLSearchParams(), null, false)).toBeNull();
    expect(getUser).not.toHaveBeenCalled();
  });
  it("accepts a verified SSR link only for the linked account", async () => {
    expect(await resolveRecoveryAccount(fixture().auth, new URLSearchParams(), "target", false)).toBe("target");
    expect(await resolveRecoveryAccount(fixture("target", "target", "other").auth, new URLSearchParams(), "target", false)).toBeNull();
  });
  it("verifies the actual fragment token independently of the existing login", async () => {
    const { auth, getUser } = fixture();
    expect(await resolveRecoveryAccount(auth, link(), "old-account", false)).toBe("target");
    expect(getUser).toHaveBeenNthCalledWith(1, "fixture-access");
  });
  it("rejects a session established for another account", async () => {
    expect(await resolveRecoveryAccount(fixture("target", "other").auth, link(), null, false)).toBeNull();
    expect(await resolveRecoveryAccount(fixture("target", "target", "other").auth, link(), null, false)).toBeNull();
  });
  it.each(["error=expired", "access_token=fixture", "type=signup&access_token=fixture&refresh_token=fixture"])("rejects invalid link %s", async query => {
    const { auth, setSession } = fixture();
    expect(await resolveRecoveryAccount(auth, new URLSearchParams(query), "target", false)).toBeNull();
    expect(setSession).not.toHaveBeenCalled();
  });
});

it.each(["type=recovery&type=invite&access_token=a&refresh_token=b", "type=recovery&access_token=a&access_token=c&refresh_token=b", "type=recovery&access_token=a&refresh_token=b&refresh_token=c", "type=recovery&access_token=&refresh_token="])("FAD-160: rejects ambiguous or empty credential fragment %s", async query => {
  const { auth, getUser, setSession } = fixture();
  expect(await resolveRecoveryAccount(auth, new URLSearchParams(query), "target", false)).toBeNull();
  expect(getUser).not.toHaveBeenCalled();
  expect(setSession).not.toHaveBeenCalled();
});
