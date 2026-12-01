import { beforeEach, expect, it, vi } from "vitest";
import { getAdminApplicationDetail } from "@/lib/repositories/admin-records";

const mocks = vi.hoisted(() => ({ from: vi.fn(), scope: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => ({ organizationId: "org" }) }));
vi.mock("@/lib/audit", () => ({}));
vi.mock("@/lib/permissions", () => ({ propertyScopeForPermission: mocks.scope }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: mocks.from }) }));
vi.mock("@/lib/supabase/server", () => ({}));

type Row = { id: string } & Record<string, unknown>;
const total = 205;
const ids = (i: number) => String(i).padStart(4, "0");
const created = (i: number) => new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString();
let rows: Record<string, Row[]>;
let failed: string | null;
const requests: { table: string; after: string | null; scoped: [string, unknown][]; included: [string, unknown[]][] }[] = [];
beforeEach(() => {
  vi.clearAllMocks(); mocks.scope.mockReturnValue(null); failed = null; requests.length = 0;
  rows = {
    Application: [{ id: "app", organizationId: "org", listingId: "listing", mainApplicantPersonId: "person-0000" }],
    Listing: [{ id: "listing", organizationId: "org", title: "Testannons" }],
    ApplicationMember: Array.from({ length: total }, (_, i) => ({ id: ids(i), applicationId: "app", personId: "person-" + ids(i), role: "CO_APPLICANT" })),
    ApplicationStatusEvent: Array.from({ length: total }, (_, i) => ({ id: ids(i), applicationId: "app", comment: "test", createdAt: created(total-i), toStatus: "NEEDS_SUPPLEMENT" })),
    Offer: Array.from({ length: total }, (_, i) => ({ id: ids(i), organizationId: "org", applicationId: "app", createdAt: created(i), status: "EXPIRED" })),
    Person: Array.from({ length: total }, (_, i) => ({ id: "person-" + ids(i), organizationId: "org", firstName: i === 204 ? "Private" : "Test", protectedIdentity: i === 204 })),
  };
  rows.ApplicationMember.push({ id: "foreign", applicationId: "other", personId: "foreign" });
  rows.Offer.push({ id: "foreign", organizationId: "other", applicationId: "app", createdAt: created(total+1) });
  rows.Person.push({ id: "person-0204", organizationId: "other", firstName: "Wrong organization", protectedIdentity: false });
  mocks.from.mockImplementation((table: string) => {
    let after: string | null = null;
    const scoped: [string,unknown][] = [], included: [string,unknown[]][] = [];
    let cap = 37;
    const run = (single = false) => {
      requests.push({ table, after, scoped: [...scoped], included: [...included] });
      if (failed === table && after !== null) return { data: null, error: { code: "57014" } };
      const data = (rows[table] ?? []).filter(r => scoped.every(([key,value]) => r[key] === value))
        .filter(r => included.every(([key,values]) => values.includes(r[key])))
        .filter(r => after === null || r.id > after).sort((a,b) => a.id.localeCompare(b.id)).slice(0,cap);
      return { data: single ? data[0] ?? null : data, error: null };
    };
    const q = { select: () => q, eq: (key:string,value:unknown) => { scoped.push([key,value]); return q; },
      in: (key:string,values:unknown[]) => { included.push([key,values]); return q; },
      or: () => q, not: () => q, order: () => q, limit: (size:number) => { cap=Math.min(cap,size); return q; },
      gt: (_key:string,id:string) => { after=id; return q; },
      maybeSingle: async () => run(true),
      then: (resolve:(r:unknown)=>unknown) => Promise.resolve(run()).then(resolve),
    };
    return q;
  });
});

it("FAD148/185: loads 205 scoped application members, supplements and offers despite server cap", async () => {
  const result = await getAdminApplicationDetail("app");
  expect(result?.members).toHaveLength(total);
  expect(result?.supplements).toHaveLength(total);
  expect(result?.offers).toHaveLength(total);
  expect(result?.supplements[0].id).toBe(ids(total-1));
  expect(result?.offers[0].id).toBe(ids(total-1));
  expect(result?.members.at(-1)?.person).toMatchObject({ firstName:"Skyddad", protectedIdentity:true });
  expect(requests.filter(r=>r.table==="Person" && r.included.length).every(r => r.scoped.some(([k,v])=>k==="organizationId" && v==="org") && r.included.every(([,v])=>v.length<=100))).toBe(true);
});

it.each(["ApplicationStatusEvent","ApplicationMember","Offer","Person"])("FAD148: rejects incomplete detail when a later %s page fails", async table => {
  failed = table;
  await expect(getAdminApplicationDetail("app")).rejects.toThrow("57014");
});

it("FAD148: denies an empty property scope before any database read", async () => {
  mocks.scope.mockReturnValue([]);
  await expect(getAdminApplicationDetail("app")).resolves.toBeNull();
  expect(mocks.from).not.toHaveBeenCalled();
});
