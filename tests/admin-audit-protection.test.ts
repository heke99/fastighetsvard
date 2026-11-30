import { beforeEach, expect, it, vi } from "vitest";
import { listAdminAuditWorkspace } from "@/lib/repositories/admin-audit-workspace";

const mocks = vi.hoisted(() => ({ from: vi.fn(), requirePermission: vi.fn(), labels: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ requirePermission: mocks.requirePermission }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: mocks.from }) }));
vi.mock("@/lib/repositories/workspace-user-labels", () => ({ readWorkspaceUserLabels: mocks.labels }));

const filters = { entity: "", action: "", actor: "", record: "", from: "", to: "" };
const event = (id: string, entityType: string, entityId: string, before: unknown = { email: "private@example.invalid" }) =>
  ({ id, entityType, entityId, before, after: { email: "changed@example.invalid" }, action: "update", actorType: "system", userId: null });
let records: Record<string, unknown[]>;
let failed: string | null;
const scopedReads: [string, string, unknown][] = [];
beforeEach(() => {
  vi.resetAllMocks(); failed = null; scopedReads.length = 0;
  mocks.requirePermission.mockResolvedValue({ organizationId: "org", roleSlugs: ["superadmin"] });
  mocks.labels.mockResolvedValue(new Map());
  records = {
    AuditEvent: [event("1","person","protected"), event("2","person","ordinary"),
      event("3","person","unknown"), event("4","user","linked-protected"),
      event("5","person","ordinary",{ protectedIdentity: true, email: "historical-private" }),
      event("6","user","unlinked"), event("7","property","property")],
    User: [{ id: "linked-protected", personId: "protected" }, { id: "unlinked", personId: null }],
    Person: [{ id: "protected", protectedIdentity: true }, { id: "ordinary", protectedIdentity: false }],
  };
  mocks.from.mockImplementation((table: string) => {
    const result = () => ({ data: records[table], error: failed === table ? { code: "57014" } : null, count: records[table]?.length });
    const q = { select: () => q, eq: (field: string, value: unknown) => { scopedReads.push([table,field,value]); return q; },
      in: () => Promise.resolve(result()), order: () => q, range: () => Promise.resolve(result()) };
    return q;
  });
});

it("redacts protected, historical and unresolvable direct identity snapshots before rendering", async () => {
  const result = await listAdminAuditWorkspace("org", filters);
  expect(result.total).toBe(7);
  for (const id of ["1","3","4","5","6"]) {
    expect(result.events.find(row => row.id === id)).toMatchObject({ protectedDetails: true, before: null, after: null });
  }
  for (const id of ["2","7"]) expect(result.events.find(row => row.id === id)).toMatchObject({ protectedDetails: false, before: { email: "private@example.invalid" } });
  expect(scopedReads).toEqual(expect.arrayContaining([["AuditEvent","organizationId","org"],["User","organizationId","org"],["Person","organizationId","org"]]));
});
it("fails closed when person protection cannot be verified", async () => {
  failed = "Person";
  await expect(listAdminAuditWorkspace("org", filters)).rejects.toThrow("skyddade uppgifter");
});
it("rejects foreign organization before reading any audit event", async () => {
  await expect(listAdminAuditWorkspace("foreign", filters)).rejects.toThrow("Behörighet");
  expect(mocks.from).not.toHaveBeenCalled();
});
