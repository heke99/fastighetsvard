import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { canFilterAdminPerson } from "@/lib/repositories/admin-records";
import { getCurrentUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

const source = (path: string) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
function actor(permissions: string[], roleSlugs: string[] = [], organizationId = "org") {
  vi.mocked(getCurrentUser).mockResolvedValue({ id: "actor", organizationId, permissions, roleSlugs } as NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>);
}
function personRow(data: { id: string; protectedIdentity: boolean } | null) {
  const query = { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn().mockResolvedValue({ data, error: null }) };
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  const from = vi.fn().mockReturnValue(query);
  vi.mocked(createAdminClient).mockReturnValue({ from } as unknown as ReturnType<typeof createAdminClient>);
  return { from, query };
}
beforeEach(() => vi.clearAllMocks());

describe("targeted person history navigation", () => {
  it("rejects actors without person read access or another organization", async () => {
    actor(["invoices:read"]);
    expect(await canFilterAdminPerson("org", "person")).toBe(false);
    actor(["persons:read"], [], "other");
    expect(await canFilterAdminPerson("org", "person")).toBe(false);
    expect(createAdminClient).not.toHaveBeenCalled();
  });
  it("limits ordinary lookups to the current organization and exact person", async () => {
    actor(["persons:read"]);
    const { query } = personRow({ id: "person", protectedIdentity: false });
    expect(await canFilterAdminPerson("org", "person")).toBe(true);
    expect(query.eq.mock.calls).toEqual([["organizationId","org"],["id","person"]]);
    expect(audit).not.toHaveBeenCalled();
  });
  it("denies protected identities to non-superadmins, and audits superadmin access", async () => {
    actor(["persons:read"], ["org-admin"]);
    personRow({ id: "person", protectedIdentity: true });
    expect(await canFilterAdminPerson("org", "person")).toBe(false);
    expect(audit).not.toHaveBeenCalled();
    actor(["*"], ["superadmin"]);
    expect(await canFilterAdminPerson("org", "person")).toBe(true);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ organizationId: "org", entityId: "person", action: "protected_person_view" }));
  });
  it("rejects a nonexistent person", async () => {
    actor(["persons:read"]);
    personRow(null);
    expect(await canFilterAdminPerson("org", "missing")).toBe(false);
  });
  it.each(["fakturor","avtal","felanmalan"])("checks targeted person access in %s", route => {
    expect(source("src/app/admin/" + route + "/page.tsx")).toContain("canFilterAdminPerson(user.organizationId, personId)");
  });
});

describe("focused workflow contracts", () => {
  it("preserves application transition and offer permission checks in the detail view", () => {
    const detail = source("src/app/admin/ansokningar/[id]/page.tsx");
    expect(detail).toContain('propertyScopeForPermission(user, "applications", "update")');
    expect(detail).toContain('propertyScopeForPermission(user, "offers", "create")');
    expect(detail).toContain('name="expectedStatus"');
    expect(detail).toContain("applicationTransitions[status]");
  });
  it("uses server-authoritative signing expiry without replacing OTP verification", () => {
    const actions = source("src/app/(portal)/mina-sidor/avtal/[id]/actions.ts");
    expect(actions).toContain("expiresAt: utcTimestampForClient(result.expiresAt)");
    expect(actions).toContain("await verifyContractSigningCode");
    expect(actions).toContain('formData.get("confirm") !== "1"');
  });
  it("keeps the original maintenance upload contract for camera and category changes", () => {
    const form = source("src/app/(portal)/mina-sidor/felanmalan/ny/MaintenanceForm.tsx");
    expect(form).toContain('name="category"');
    expect(form).toContain('capture="environment"');
    expect(form).toContain("maintenanceUploadFile.safeParse");
    expect(form).toContain("createMaintenanceAction(previous, formData)");
  });
});
