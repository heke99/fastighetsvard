import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAdminNavigationCounts } from "@/lib/repositories/admin-navigation";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getWorkOrderWorkspaceDetail, listWorkOrderWorkspace } from "@/lib/repositories/work-order-workspace";
import { isWorkOrderScheduleOverdue, parseWorkOrderFilters, workOrderFilterQuery } from "@/lib/work-order-workspace";
import { listWorkspaceNotes } from "@/lib/repositories/maintenance-workspace";
import { listNotes, listNotesForEntities, listNotesPage } from "@/lib/repositories/notes";
import { readWorkspaceUserLabels } from "@/lib/repositories/workspace-user-labels";

vi.mock("@/lib/auth", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

const contractor: CurrentUser = { id: "worker", email: "worker@example.test", organizationId: "org-a", personId: null, supplierId: "supplier-a", permissions: [], roleSlugs: ["contractor"], roleNames: [], person: null };
type Row = Record<string, any>;

function database(tables: Record<string, Row[]>, rangeErrors = false) {
  const calls: { table: string; columns?: string; filters: [string, string, unknown][]; range?: number[] }[] = [];
  const from = vi.fn((table: string) => {
    const call: typeof calls[number] = { table, filters: [] };
    calls.push(call);
    let single = false;
    const query = {
      select: (columns: string) => { call.columns = columns; return query; },
      eq: (key: string, value: unknown) => { call.filters.push(["eq", key, value]); return query; },
      is: (key: string, value: unknown) => { call.filters.push(["eq", key, value]); return query; },
      in: (key: string, values: unknown[]) => { call.filters.push(["in", key, values]); return query; },
      lt: (key: string, value: string) => { call.filters.push(["lt", key, value]); return query; },
      gte: (key: string, value: string) => { call.filters.push(["gte", key, value]); return query; },
      ilike: (key: string, value: string) => { call.filters.push(["ilike", key, value]); return query; },
      order: () => query,
      limit: () => query,
      range: (start: number, end: number) => { call.range = [start, end]; return query; },
      maybeSingle: () => { single = true; return query; },
      then: (resolve: (value: unknown) => unknown) => {
        const matching = (tables[table] ?? []).filter(row => call.filters.every(([operator, key, value]) => {
          if (operator === "eq") return row[key] === value;
          if (operator === "in") return (value as unknown[]).includes(row[key]);
          if (operator === "lt") return row[key] && row[key] < (value as string);
          if (operator === "gte") return row[key] && row[key] >= (value as string);
          return true;
        }));
        if (rangeErrors && call.range && call.range[0] > 0 && call.range[0] >= matching.length) return resolve({ data: null, error: { code: "PGRST103" }, count: null });
        const data = call.range ? matching.slice(call.range[0], call.range[1] + 1) : matching;
        return resolve({ data: single ? data[0] ?? null : data, error: null, count: matching.length });
      },
    };
    return query;
  });
  vi.mocked(createAdminClient).mockReturnValue({ from } as unknown as ReturnType<typeof createAdminClient>);
  return calls;
}

beforeEach(() => { vi.clearAllMocks(); vi.mocked(getCurrentUser).mockResolvedValue(contractor); });

describe("work-order workspace authorization and reads", () => {
  it("rejects an unauthenticated read before opening the admin database client", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null);
    await expect(listWorkOrderWorkspace(parseWorkOrderFilters({}), 1, true)).rejects.toThrow("Behörighet");
    expect(createAdminClient).not.toHaveBeenCalled();
  });
  it("uses the authenticated supplier and organization for list and direct detail", async () => {
    const calls = database({ WorkOrder: [
      { id: "own", organizationId: "org-a", supplierId: "supplier-a", status: "OFFERED" },
      { id: "foreign-supplier", organizationId: "org-a", supplierId: "supplier-b", status: "OFFERED" },
      { id: "foreign-org", organizationId: "org-b", supplierId: "supplier-a", status: "OFFERED" },
    ], Supplier: [{ id: "supplier-a", organizationId: "org-a", name: "Own company" }] });
    const list = await listWorkOrderWorkspace(parseWorkOrderFilters({ entreprenor: "supplier-b" }, true), 1, true);
    expect(list.items.map(row => row.id)).toEqual(["own"]);
    expect(await getWorkOrderWorkspaceDetail("foreign-supplier", true)).toBeNull();
    expect(await getWorkOrderWorkspaceDetail("foreign-org", true)).toBeNull();
    expect(calls.filter(call => call.table === "WorkOrder").every(call => call.filters.some(filter => filter[1] === "supplierId" && filter[2] === "supplier-a"))).toBe(true);
  });
  it.each([true, null])("hides protected or unverifiable contact phone numbers (%s) while retaining the work instructions", async protectedIdentity => {
    database({
      WorkOrder: [{ id: "own", organizationId: "org-a", supplierId: "supplier-a", requestId: "request", description: "Repair tap", status: "BOOKED" }],
      MaintenanceRequest: [{ id: "request", organizationId: "org-a", personId: "protected", contactPhone: "never-render", unitId: "unit" }],
      Person: protectedIdentity === null ? [] : [{ id: "protected", organizationId: "org-a", protectedIdentity }],
      Unit: [{ id: "unit", organizationId: "org-a", address: "Service address" }],
      Supplier: [{ id: "supplier-a", organizationId: "org-a", name: "Own company" }],
    });
    const order = await getWorkOrderWorkspaceDetail("own", true);
    expect(order?.request.contactPhone).toBeNull();
    expect(order?.description).toBe("Repair tap");
    expect(JSON.stringify(order)).not.toContain("never-render");
  });
  it("applies page bounds, assignment and booking filters before reading results", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({ ...contractor, permissions: ["workorders:read"], roleSlugs: ["caretaker"], supplierId: null });
    const calls = database({});
    await listWorkOrderWorkspace(parseWorkOrderFilters({ entreprenor: "internal", tid: "overdue", prio: "URGENT", q: "#12" }), 3);
    const read = calls[0];
    expect(read.range).toEqual([100, 149]);
    expect(read.filters).toContainEqual(["eq", "organizationId", "org-a"]);
    expect(read.filters).toContainEqual(["eq", "supplierId", null]);
    expect(read.filters).toContainEqual(["eq", "orderNumber", 12]);
    expect(read.filters).toContainEqual(["eq", "priority", "URGENT"]);
    expect(read.filters.some(filter => filter[0] === "lt" && filter[1] === "scheduledAt")).toBe(true);
  });
  it.each([false, true, null])("reads staff assignee names through the scoped Person record and masks protected or missing people (%s)", async protectedIdentity => {
    vi.mocked(getCurrentUser).mockResolvedValue({ ...contractor, permissions: ["workorders:read"], roleSlugs: ["caretaker"], supplierId: null });
    const calls = database({
      WorkOrder: [{ id: "internal", organizationId: "org-a", assigneeUserId: "staff", status: "IN_PROGRESS" }],
      User: [{ id: "staff", organizationId: "org-a", personId: "staff-person", email: "private@example.test" }],
      Person: protectedIdentity === null ? [] : [{ id: "staff-person", organizationId: "org-a", firstName: "Alex", lastName: "Test", protectedIdentity }],
    });
    const order = await getWorkOrderWorkspaceDetail("internal");
    expect(order?.assignee).toEqual({ id: "staff", name: protectedIdentity === false ? "Alex Test" : "Skyddad användare" });
    expect(JSON.stringify(order)).not.toContain("private@example.test");
    expect(calls.find(call => call.table === "User")?.columns).toBe("id,personId");
    expect(calls.find(call => call.table === "Person")?.filters).toContainEqual(["eq", "organizationId", "org-a"]);
  });
  it("loads an internal note author through Person without querying nonexistent User name columns", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({ ...contractor, permissions: ["workorders:read"], roleSlugs: ["caretaker"], supplierId: null });
    database({
      WorkOrder: [{ id: "internal", organizationId: "org-a" }],
      Note: [{ id: "note", organizationId: "org-a", entityType: "WORK_ORDER", entityId: "internal", deletedAt: null, authorUserId: "staff", body: "Internal" }],
      User: [{ id: "staff", organizationId: "org-a", personId: "staff-person", email: "private@example.test" }],
      Person: [{ id: "staff-person", organizationId: "org-a", firstName: "Alex", lastName: "Test", protectedIdentity: false }],
    });
    const result = await listWorkspaceNotes("WORK_ORDER", "internal");
    expect(result.notes[0].author).toEqual({ id: "staff", name: "Alex Test" });
  });
  it("uses the dashboard's unfinished statuses for an urgent queue while keeping finished reports separately reachable", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({ ...contractor, permissions: ["workorders:read"], roleSlugs: ["caretaker"], supplierId: null });
    database({ WorkOrder: ["CREATED", "OFFERED", "ACCEPTED", "REJECTED", "BOOKED", "IN_PROGRESS", "DONE", "APPROVED", "INVOICED", "CANCELLED"].map(status => ({ id: status, organizationId: "org-a", priority: "URGENT", status })) });
    const menu = await getAdminNavigationCounts();
    const incoming = await listWorkOrderWorkspace(parseWorkOrderFilters({ status: "new" }), 1);
    expect(incoming.items.map(order => order.status)).toEqual(["CREATED", "OFFERED", "ACCEPTED"]);
    expect(menu["/admin/arbetsorder"]).toBe(incoming.total);
    const active = await listWorkOrderWorkspace(parseWorkOrderFilters({ status: "active", prio: "URGENT" }), 1);
    expect(active.items.map(order => order.status)).toEqual(["CREATED", "OFFERED", "ACCEPTED", "REJECTED", "BOOKED", "IN_PROGRESS"]);
    const completed = await listWorkOrderWorkspace(parseWorkOrderFilters({ status: "DONE" }), 1);
    expect(completed.items.map(order => order.status)).toEqual(["DONE"]);
  });
  it("keeps the filtered queue count after a page moves out of range", async () => {
    database({ WorkOrder: [{ id: "own", organizationId: "org-a", supplierId: "supplier-a", status: "OFFERED" }] }, true);
    const result = await listWorkOrderWorkspace(parseWorkOrderFilters({}), 99, true);
    expect(result).toEqual({ items: [], total: 1 });
  });
  it("keeps both shared notes APIs organization-scoped and never falls back to an unauthorized author's email", async () => {
    const calls = database({
      Note: [
        { id: "own-note", organizationId: "org-a", entityType: "PROPERTY", entityId: "property", deletedAt: null, authorUserId: "staff", body: "Own" },
        { id: "foreign-author-note", organizationId: "org-a", entityType: "PROPERTY", entityId: "property", deletedAt: null, authorUserId: "foreign", body: "Other" },
      ],
      User: [{ id: "staff", organizationId: "org-a", personId: null, email: "never-render@example.test" }, { id: "foreign", organizationId: "org-b", personId: "person-b", email: "foreign@example.test" }],
      Person: [{ id: "person-b", organizationId: "org-b", firstName: "Foreign", lastName: "Person", protectedIdentity: false }],
    });
    const single = await listNotes({ organizationId: "org-a", entityType: "PROPERTY", entityId: "property" });
    const grouped = await listNotesForEntities({ organizationId: "org-a", entityType: "PROPERTY", entityIds: ["property"] });
    expect(grouped.get("property")).toEqual(single);
    expect(single.map(note => note.author?.name)).toEqual(["Användare utan namn", "Okänd användare"]);
    expect(JSON.stringify(single)).not.toContain("@example.test");
    expect(calls.filter(call => call.table === "User").every(call => call.filters.some(filter => filter[1] === "organizationId" && filter[2] === "org-a"))).toBe(true);
  });
});

describe("work-order navigation and time labels", () => {
  it("preserves recognized filter values without accepting a supplier from a contractor URL", () => {
    expect(workOrderFilterQuery(parseWorkOrderFilters({ status: "DONE", prioritet: "URGENT", tid: "overdue", q: " tap ", entreprenor: "other" }, true))).toEqual({ status: "DONE", prio: "URGENT", tid: "overdue", q: "tap" });
    expect(parseWorkOrderFilters({ status: ["DONE", "INVOICED"], tid: "anything", sort: "invalid" })).toMatchObject({ status: "active", schedule: "all", sort: "priority" });
  });
  it("only labels an unfinished scheduled order overdue and treats database timestamps as UTC", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    expect(isWorkOrderScheduleOverdue("BOOKED", "2026-12-01T11:00:00", now)).toBe(true);
    expect(isWorkOrderScheduleOverdue("BOOKED", "2026-12-01T13:00:00Z", now)).toBe(false);
    expect(isWorkOrderScheduleOverdue("DONE", "2026-12-01T11:00:00", now)).toBe(false);
    expect(isWorkOrderScheduleOverdue("CANCELLED", "2026-12-01T11:00:00", now)).toBe(false);
    expect(isWorkOrderScheduleOverdue("BOOKED", null, now)).toBe(false);
  });
});

it("notes history remains reachable beyond 1000 rows and recounts an out-of-range page", async()=>{
  const notes=Array.from({length:1051},(_,i)=>({id:String(i),organizationId:"org-a",entityType:"PROPERTY",entityId:"property",deletedAt:null,body:"Note "+i,authorUserId:null}));
  notes.push({id:"foreign",organizationId:"org-b",entityType:"PROPERTY",entityId:"property",deletedAt:null,body:"foreign",authorUserId:null});
  const calls=database({Note:notes},true);
  const last=await listNotesPage({organizationId:"org-a",entityType:"PROPERTY",entityId:"property",page:22,pageSize:50});
  expect(last.total).toBe(1051);
  expect(last.items.map(row=>row.id)).toEqual(["1050"]);
  expect(await listNotesPage({organizationId:"org-a",entityType:"PROPERTY",entityId:"property",page:99,pageSize:50})).toEqual({items:[],total:1051});
  expect(calls.filter(call=>call.table==="Note").every(call=>call.filters.some(filter=>filter[1]==="organizationId"&&filter[2]==="org-a"))).toBe(true);
});
it.each([null,undefined])("unverified protection marker %s masks names even with an email fallback",async protectedIdentity=>{
  database({User:[{id:"staff",organizationId:"org-a",personId:"person",email:"private@example.invalid"}],Person:[{id:"person",organizationId:"org-a",firstName:"Private",lastName:"Name",protectedIdentity}]});
  expect((await readWorkspaceUserLabels("org-a",["staff"],true)).get("staff")).toEqual({id:"staff",name:"Skyddad användare"});
});
