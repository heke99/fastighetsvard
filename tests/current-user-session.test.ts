import { AuthRetryableFetchError, AuthSessionMissingError } from "@supabase/supabase-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getCurrentUser, getCurrentUserSession, requirePermission } from "@/lib/auth";
import { GET as exportGdpr } from "@/app/api/auth/gdpr-export/route";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), exportPerson: vi.fn(), audit: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(async () => ({ auth: { getUser: mocks.getUser }, rpc: mocks.rpc })),
}));
vi.mock("@/lib/repositories/auth-reconciliation", () => ({ reconcileVerifiedAuthUser: vi.fn() }));
vi.mock("@/lib/repositories/portal-records", () => ({ getMyGdprExport: mocks.exportPerson }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));

const profile = {
  id: "profile", email: "test@example.test", organizationId: "org", personId: "person",
  permissions: ["units:read"], roleSlugs: ["org-admin"], propertyPermissions: [],
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.getUser.mockResolvedValue({ data: { user: { id: "auth-user" } }, error: null });
  mocks.rpc.mockResolvedValue({ data: profile, error: null });
});

afterEach(() => vi.restoreAllMocks());

it("keeps protected data inaccessible on an RPC failure and reads current roles again after recovery", async () => {
  mocks.rpc.mockResolvedValue({ data: null, error: { code: "57014" } });
  await expect(getCurrentUserSession()).resolves.toEqual({ status: "unavailable", user: null });
  await expect(getCurrentUser()).resolves.toBeNull();
  const unavailableError = { code: "authorization_unavailable", digest: "authorization_unavailable" };
  await expect(getCurrentUser({ onUnavailable: "throw" })).rejects.toMatchObject(unavailableError);
  await expect(requirePermission("units", "read", { onUnavailable: "throw" })).rejects.toMatchObject(unavailableError);
  const unavailable = await exportGdpr(new Request("http://localhost/api/auth/gdpr-export"));
  expect(unavailable.status).toBe(503);
  expect(unavailable.headers.get("cache-control")).toBe("private, no-store");
  await expect(unavailable.json()).resolves.toMatchObject({ error: { code: "authorization_unavailable" } });
  expect(mocks.exportPerson).not.toHaveBeenCalled();
  expect(mocks.audit).not.toHaveBeenCalled();

  mocks.rpc.mockResolvedValue({ data: profile, error: null });
  await expect(getCurrentUserSession()).resolves.toMatchObject({ status: "authenticated", user: profile });
  mocks.exportPerson.mockResolvedValue({ id: "person" });
  const restored = await exportGdpr(new Request("http://localhost/api/auth/gdpr-export"));
  expect(restored.status).toBe(200);
  expect(mocks.exportPerson).toHaveBeenCalledWith("org", "person");
});

it("does not run app role lookup or exporter for a genuinely absent session", async () => {
  mocks.getUser.mockResolvedValue({ data: { user: null }, error: new AuthSessionMissingError() });
  await expect(getCurrentUserSession()).resolves.toEqual({ status: "unauthenticated", user: null });
  await expect(getCurrentUser({ onUnavailable: "throw" })).resolves.toBeNull();
  const response = await exportGdpr(new Request("http://localhost/api/auth/gdpr-export"));
  expect(response.status).toBe(401);
  expect(mocks.rpc).not.toHaveBeenCalled();
  expect(mocks.exportPerson).not.toHaveBeenCalled();
});

it("distinguishes an Auth transport failure from a missing session", async () => {
  mocks.getUser.mockResolvedValue({ data: { user: null }, error: new AuthRetryableFetchError("Unavailable", 503) });
  await expect(getCurrentUserSession()).resolves.toEqual({ status: "unavailable", user: null });
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("treats a verified identity without an active app profile as unauthenticated for app pages", async () => {
  mocks.rpc.mockResolvedValue({ data: null, error: null });
  await expect(getCurrentUserSession()).resolves.toEqual({ status: "unauthenticated", user: null });
});

it("cannot fall back to a role when a context response contains malformed permissions", async () => {
  mocks.rpc.mockResolvedValue({ data: { ...profile, propertyPermissions: [{ propertyId: "property", permissions: [42] }] }, error: null });
  await expect(getCurrentUserSession()).resolves.toEqual({ status: "unavailable", user: null });
});
