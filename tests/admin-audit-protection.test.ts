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

it("FAD143 masks protected and unresolved person references in related entity snapshots", async () => {
  records.AuditEvent.push(event("8", "contract", "c", { parties: [{ tenantPersonId: "protected", name: "private" }] }));
  records.AuditEvent.push(event("9", "invoice", "i", { personId: "unknown" }));
  records.AuditEvent.push(event("10", "maintenance", "m", { person: { protectedIdentity: true } }));
  records.AuditEvent.push(event("11", "contract", "c2", { parties: [{ personId: "ordinary" }] }));
  records.AuditEvent.push(event("12", "contract", "c3", { personId: { invalid: true } }));
  const result = await listAdminAuditWorkspace("org", filters);
  for (const id of ["8", "9", "10", "12"]) expect(result.events.find(row => row.id === id)).toMatchObject({ protectedDetails: true, before: null, after: null });
  expect(result.events.find(row => row.id === "11")).toMatchObject({ protectedDetails: false, before: { parties: [{ personId: "ordinary" }] } });
});

it("FAD143 masks embedded person identities and plural references without a protection marker", async () => {
  records.AuditEvent.push(event("13", "contract", "c4", { tenant: { id: "protected", name: "private" } }));
  records.AuditEvent.push(event("14", "invoice", "i2", { customer: { id: "unknown", name: "private" } }));
  records.AuditEvent.push(event("15", "application", "a", { applicant: { name: "unresolved" } }));
  records.AuditEvent.push(event("16", "contract", "c5", { personIds: ["ordinary", "protected"] }));
  records.AuditEvent.push(event("17", "contract", "c6", { tenant: { id: "ordinary", name: "public" } }));
  records.AuditEvent.push(event("18", "contract", "c7", { personIds: "ordinary" }));
  const result = await listAdminAuditWorkspace("org", filters);
  for (const id of ["13", "14", "15", "16", "18"]) expect(result.events.find(row => row.id === id)).toMatchObject({ protectedDetails: true, before: null, after: null });
  expect(result.events.find(row => row.id === "17")).toMatchObject({ protectedDetails: false, before: { tenant: { id: "ordinary", name: "public" } } });
});

it("FAD143: masks snake-case and plural identities and protected person actors", async () => {
  records.AuditEvent.push(event("19","contract","c",{ tenants:[{id:"protected",name:"private"}] }));
  records.AuditEvent.push(event("20","invoice","i",{ customer_person_id:"unknown" }));
  records.AuditEvent.push(event("21","application","a",{ applicants:[{name:"unresolved"}] }));
  records.AuditEvent.push(event("22","contract","c",{ people:[{id:"ordinary"}] }));
  records.AuditEvent.push(event("23","person","ordinary",{ protected_identity:null, name:"unverified" }));
  records.AuditEvent.push({...event("24","maintenance_request","m",{title:"private"}),actorType:"person",actorId:"protected"});
  records.AuditEvent.push({...event("25","maintenance_request","m"),actorType:"person",actorId:null});
  const result=await listAdminAuditWorkspace("org",filters);
  for(const id of ["19","20","21","23","24","25"])expect(result.events.find(row=>row.id===id)).toMatchObject({protectedDetails:true,before:null,after:null});
  expect(result.events.find(row=>row.id==="22")).toMatchObject({protectedDetails:false,before:{people:[{id:"ordinary"}]}});
});
it("historical raw audit secrets are redacted before leaving the repository",async()=>{
  records.AuditEvent.push(event("26","property","property",{title:"Visible",nested:{access_token:"private",PASSWORD_HASH:"private",clientSecret:"private"},apiKey:"private"}));
  const result=await listAdminAuditWorkspace("org",filters);
  expect(result.events.find(row=>row.id==="26")?.before).toEqual({title:"Visible",nested:{access_token:"[REDACTED]",PASSWORD_HASH:"[REDACTED]",clientSecret:"[REDACTED]"},apiKey:"[REDACTED]"});
});
