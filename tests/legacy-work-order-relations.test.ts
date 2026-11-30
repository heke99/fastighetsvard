import { beforeEach, expect, it, vi } from "vitest";
import { listAdminWorkOrders, listContractorWorkOrders } from "@/lib/repositories/admin-records";

const mocks = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: mocks.from }) }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: vi.fn() }));

type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;
let predicates: [string,string,unknown][] = [];
let failingTable: string | null;
beforeEach(() => {
  vi.resetAllMocks(); predicates = []; failingTable = null;
  tables = {
    WorkOrder: ["protected","normal","missing","guest","foreign"].map(id => ({
      id, organizationId: "org", supplierId: "vendor", requestId: "request-"+id,
    })),
    MaintenanceRequest: ["protected","normal","missing","guest","foreign"].map(id => ({
      id: "request-"+id, organizationId: id === "foreign" ? "other" : "org",
      personId: id === "guest" ? null : id, contactPhone: "phone-"+id, unitId: "unit", propertyId: null,
    })),
    Supplier: [{ id: "vendor", organizationId: "other", name: "foreign supplier" }],
    Unit: [{ id: "unit", organizationId: "other", address: "foreign address" }],
    Person: [{ id: "protected", organizationId: "org", protectedIdentity: true }, { id: "normal", organizationId: "org", protectedIdentity: false }, { id: "missing", organizationId: "other", protectedIdentity: false }],
    Document: [{ id: "foreign-document", organizationId: "other", workOrderId: "protected", archivedAt: null }, { id: "owned-document", organizationId: "org", workOrderId: "protected", archivedAt: null }],
  };
  mocks.from.mockImplementation((table: string) => {
    let rows = [...(tables[table] ?? [])];
    const result = () => ({ data: rows, error: failingTable === table ? { code: "57014" } : null, count: rows.length });
    const q = { select: () => q, eq: (field: string, value: unknown) => { predicates.push([table,field,value]); rows = rows.filter(row => row[field] === value); return q; },
      in: (field: string, values: unknown[]) => { rows = rows.filter(row => values.includes(row[field])); return q; },
      is: (field: string, value: unknown) => { rows = rows.filter(row => row[field] === value); return q; },
      gt: (field: string, value: string) => { rows = rows.filter(row => String(row[field]) > value); return q; },
      order: () => q, limit: () => q, range: () => Promise.resolve(result()),
      then: (resolve: (v: unknown) => unknown) => Promise.resolve(result()).then(resolve) };
    return q;
  });
});

it.each([() => listAdminWorkOrders("org"), () => listContractorWorkOrders("vendor","org")])("scopes every related record and masks protected or unresolved contacts", async read => {
  const { items } = await read();
  const byId = Object.fromEntries(items.map(item => [item.id,item]));
  expect(byId.protected.request.contactPhone).toBeNull();
  expect(byId.missing.request.contactPhone).toBeNull();
  expect(byId.normal.request.contactPhone).toBe("phone-normal");
  expect(byId.guest.request.contactPhone).toBe("phone-guest");
  expect(byId.foreign.request).toBeNull();
  expect(byId.protected.request.unit).toBeNull();
  expect(byId.protected.supplier).toBeNull();
  expect(byId.protected.documents.map((row: Row) => row.id)).toEqual(["owned-document"]);
  for (const table of ["WorkOrder","MaintenanceRequest","Supplier","Document","Unit","Person"])
    expect(predicates).toContainEqual([table,"organizationId","org"]);
});
it("fails closed when the identity lookup fails", async () => {
  failingTable = "Person";
  await expect(listAdminWorkOrders("org")).rejects.toThrow("Arbetsorderns kontakt");
});
