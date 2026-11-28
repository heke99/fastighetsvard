import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { listAdminUsersAndRoles } from "@/lib/repositories/admin-records";
import { listApiKeyWorkspace } from "@/lib/repositories/api-key-workspace";
import { revokeApiKeyAction } from "@/app/admin/actions";
import { revokeApiKeyFormAction } from "@/app/admin/api-nycklar/revoke-action";
import { settingsNavigation, permissionLabel, apiScopeLabel } from "@/lib/settings-navigation";
import { RoleSelect } from "@/components/admin/RoleSelect";
import { RolePermissionPicker } from "@/components/admin/RolePermissionPicker";

vi.mock("@/lib/auth", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/audit", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/app/admin/actions", () => ({ revokeApiKeyAction: vi.fn() }));

type Row = Record<string, any>;
type Call = { table: string; columns: string; filters: [string, string, unknown][]; range?: number[]; limit?: number; or: string[] };
const actor: CurrentUser = { id: "admin", email: "staff@example.test", organizationId: "org-a", personId: null, supplierId: null, permissions: ["users:read", "apikeys:read"], roleSlugs: ["org-admin"], roleNames: [], person: null };
function database(tables: Record<string, Row[]>, rangeErrors = false) {
  const calls: Call[] = [];
  const from = vi.fn((table: string) => {
    const call: Call = { table, columns: "", filters: [], or: [] };
    calls.push(call);
    const query = {
      select: (columns: string) => { call.columns = columns; return query; },
      eq: (key: string, value: unknown) => { call.filters.push(["eq", key, value]); return query; },
      is: (key: string, value: unknown) => { call.filters.push(["eq", key, value]); return query; },
      in: (key: string, value: unknown[]) => { call.filters.push(["in", key, value]); return query; },
      gt: (key: string, value: unknown) => { call.filters.push(["gt", key, value]); return query; },
      lte: (key: string, value: unknown) => { call.filters.push(["lte", key, value]); return query; },
      ilike: (key: string, value: string) => { call.filters.push(["ilike", key, value]); return query; },
      or: (value: string) => { call.or.push(value); return query; },
      order: () => query,
      range: (start: number, end: number) => { call.range = [start, end]; return query; },
      limit: (value: number) => { call.limit = value; return query; },
      then: (resolve: (value: unknown) => unknown) => {
        const matching = (tables[table] ?? []).filter(row => call.filters.every(([operator, key, value]) => {
          if (key.includes(".")) return true;
          if (operator === "eq") return row[key] === value;
          if (operator === "in") return (value as unknown[]).includes(row[key]);
          if (operator === "gt") return row[key] > (value as string);
          if (operator === "lte") return row[key] !== null && row[key] <= (value as string);
          if (operator === "ilike") return String(row[key]).includes(String(value).slice(1, -1).replace(/\\([\\%_])/g, "$1"));
          return true;
        }));
        if (rangeErrors && call.range && call.range[0] > 0 && call.range[0] >= matching.length) return resolve({ data: null, error: { code: "PGRST103" }, count: null });
        let data = call.range ? matching.slice(call.range[0], call.range[1] + 1) : matching.slice(0, call.limit);
        if (table === "ApiKey") data = data.map(row => Object.fromEntries(Object.entries(row).filter(([key]) => call.columns.split(",").includes(key))));
        return resolve({ data, error: null, count: matching.length });
      },
    };
    return query;
  });
  vi.mocked(createAdminClient).mockReturnValue({ from } as unknown as ReturnType<typeof createAdminClient>);
  return calls;
}
beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("React", React); vi.mocked(getCurrentUser).mockResolvedValue(actor); });
afterEach(() => vi.unstubAllGlobals());

describe("settings navigation and deliberate role selection", () => {
  it("shows only destinations the current account can read", () => {
    expect(settingsNavigation(["users:read", "apikeys:create"]).map(link => link.href)).toEqual(["/admin/anvandare", "/admin/anvandare?vy=roller"]);
    expect(settingsNavigation([])).toEqual([]);
    expect(settingsNavigation(["*"])).toHaveLength(7);
    expect(permissionLabel("maintenance:update")).toBe("Felanmälningar: Ändra");
    expect(apiScopeLabel("credit-notes:write")).toBe("Kreditnotor: skriva");
  });
  it("requires an explicit role choice and explains an existing role without preselecting privileged access", () => {
    const roles = [{ id: "owner", name: "Ägare", description: "Fullt ansvar", permissions: ["*"] }];
    const blank = renderToStaticMarkup(<RoleSelect id="new-role" roles={roles} />);
    expect(blank).toContain('<option value="" disabled="" selected="">Välj roll</option>');
    expect(blank).not.toContain('<option value="owner" selected');
    const assigned = renderToStaticMarkup(<RoleSelect id="existing-role" roles={roles} defaultValue="owner" />);
    expect(assigned).toContain("Fullständig åtkomst till alla funktioner");
  });
  it("offers no full-access shortcut to a non-owner and starts with no permission grants", () => {
    const html = renderToStaticMarkup(<RolePermissionPicker canGrantAll={false} />);
    expect(html).toContain('name="permissions" value=""');
    expect(html).not.toContain("Ge fullständig åtkomst");
    expect(html).not.toContain('checked=""');
  });
});

describe("paged settings reads", () => {
  it("does not access API keys without read permission", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({ ...actor, permissions: ["apikeys:create"] });
    await expect(listApiKeyWorkspace({})).rejects.toThrow("Behörighet");
    expect(createAdminClient).not.toHaveBeenCalled();
  });
  it("scopes API key detail to the organization and excludes the stored key hash", async () => {
    database({ ApiKey: [
      { id: "own", organizationId: "org-a", name: "Integration", keyHash: "stored-secret", keyPrefix: "prefix" },
      { id: "other", organizationId: "org-b", name: "Other", keyHash: "another-secret" },
    ] });
    const own = await listApiKeyWorkspace({ id: "own" });
    expect(own.items).toEqual([{ id: "own", name: "Integration", keyPrefix: "prefix" }]);
    expect(JSON.stringify(own)).not.toContain("secret");
    expect((await listApiKeyWorkspace({ id: "other" })).items).toEqual([]);
  });
  it("applies API key validity and pagination in the database query", async () => {
    const calls = database({});
    await listApiKeyWorkspace({ page: 4, status: "active", search: "ERP%" });
    expect(calls[0].range).toEqual([150, 199]);
    expect(calls[0].filters).toContainEqual(["eq", "organizationId", "org-a"]);
    expect(calls[0].filters).toContainEqual(["eq", "revokedAt", null]);
    expect(calls[0].filters).toContainEqual(["ilike", "name", "%ERP\\%%"]);
    expect(calls[0].or[0]).toMatch(/^expiresAt\.is\.null,expiresAt\.gt\./);
  });
  it("returns exact user totals across pages and never includes another organization", async () => {
    database({ User: [...Array.from({ length: 51 }, (_, index) => ({ id: `account-${index}`, organizationId: "org-a", personId: null, email: `account-${index}@example.test` })), { id: "foreign", organizationId: "org-b" }] });
    const result = await listAdminUsersAndRoles("org-a", { page: 2 });
    expect(result.total).toBe(51);
    expect(result.users.map(user => user.id)).toEqual(["account-50"]);
  });
  it("preserves exact totals when an outdated page URL is beyond the last page", async () => {
    database({ ApiKey: [{ id: "key", organizationId: "org-a" }], User: [{ id: "staff", organizationId: "org-a", personId: null, email: "staff@example.test" }] }, true);
    const keys = await listApiKeyWorkspace({ page: 9 });
    const users = await listAdminUsersAndRoles("org-a", { page: 9 });
    expect(keys).toEqual({ items: [], total: 1 });
    expect(users.users).toEqual([]);
    expect(users.total).toBe(1);
  });
  it("masks both protected and unverifiable person email and constrains email search by the joined person organization", async () => {
    const calls = database({
      User: [{ id: "protected", organizationId: "org-a", personId: "person-a", email: "sensitive@example.test" }, { id: "missing", organizationId: "org-a", personId: "foreign-person", email: "sensitive-other@example.test" }],
      Person: [{ id: "person-a", organizationId: "org-a", protectedIdentity: true }, { id: "foreign-person", organizationId: "org-b", protectedIdentity: false }],
    });
    const result = await listAdminUsersAndRoles("org-a", { search: "sensitive" });
    expect(result.users.map(user => user.email)).toEqual(["Skyddad uppgift", "Skyddad uppgift"]);
    const read = calls.find(call => call.table === "User")!;
    expect(read.filters).toContainEqual(["eq", "searchPerson.organizationId", "org-a"]);
    expect(read.filters).toContainEqual(["eq", "searchPerson.protectedIdentity", false]);
    expect(read.or).toEqual(["personId.is.null,searchPerson.not.is.null"]);
  });
});

describe("API key revocation confirmation", () => {
  it("requires confirmation before invoking the canonical mutation", async () => {
    const data = new FormData(); data.set("apiKeyId", "key-a");
    expect((await revokeApiKeyFormAction({ status: "idle" }, data)).status).toBe("error");
    expect(revokeApiKeyAction).not.toHaveBeenCalled();
    data.set("confirm", "yes");
    vi.mocked(revokeApiKeyAction).mockResolvedValue();
    expect((await revokeApiKeyFormAction({ status: "idle" }, data)).status).toBe("success");
    expect(revokeApiKeyAction).toHaveBeenCalledWith(data);
  });
  it("returns canonical permission or concurrency errors without reporting success", async () => {
    const data = new FormData(); data.set("apiKeyId", "key-a"); data.set("confirm", "yes");
    vi.mocked(revokeApiKeyAction).mockRejectedValue(new Error("Behörighet saknas."));
    expect(await revokeApiKeyFormAction({ status: "idle" }, data)).toEqual({ status: "error", message: "Behörighet saknas." });
  });
});
