import { beforeEach, describe, expect, it, vi } from "vitest";
const { from, adminFrom } = vi.hoisted(() => ({ from: vi.fn(), adminFrom: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({ from }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: adminFrom }) }));
import { getMyMaintenanceRequest, listMyInvoiceHistoryPage, listMyMaintenanceHistoryPage } from "@/lib/repositories/portal-records";

beforeEach(() => vi.resetAllMocks());

function fixture(total: number) {
  const rows = Array.from({ length: total }, (_, index) => ({ id: String(index), organizationId: "org" }));
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn(async (start: number, end: number) => ({ data: rows.slice(start,end+1), error: null, count: total })),
  };
  from.mockReturnValue(query);
  return { query, rows };
}

describe("FAD-148: complete portal histories", () => {
  it("includes invoices beyond the previous 50-record cap", async () => {
    const { query, rows } = fixture(121);
    const result = await listMyInvoiceHistoryPage("person", 3);
    expect(result.items).toEqual(rows.slice(100));
    expect(result.total).toBe(121);
    expect(query.eq).toHaveBeenCalledWith("personId", "person");
    expect(query.range).toHaveBeenCalledWith(100,149);
    expect(query.order).toHaveBeenCalledWith("id", {ascending:true});
  });
  it("includes maintenance records beyond the previous 100-record cap", async () => {
    const { query, rows } = fixture(121);
    const result = await listMyMaintenanceHistoryPage("person", 3);
    expect(result.items.map(row => row.id)).toEqual(rows.slice(100).map(row=>row.id));
    expect(result.total).toBe(121);
    expect(query.eq).toHaveBeenCalledWith("personId", "person");
    expect(query.range).toHaveBeenCalledWith(100,149);
  });
  it("recovers total and last-page navigation when the requested offset is out of range", async () => {
    const { query } = fixture(121);
    query.range.mockResolvedValueOnce({ data: [], error: {code:"PGRST103"} as never, count: null as never });
    const fallback = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockResolvedValue({count:121,error:null}) };
    from.mockReturnValueOnce(query).mockReturnValueOnce(fallback);
    const result = await listMyInvoiceHistoryPage("person", 50);
    expect(result).toEqual({items:[],total:121});
    expect(fallback.eq).toHaveBeenCalledWith("personId","person");
  });
});

it("keeps the historical unit address and resolves the property for common areas", async () => {
  const property = { id: "property", organizationId: "org", address: "Gårdsgatan 1" };
  const unit = { id: "unit", organizationId: "org", address: "Gårdsgatan 3" };
  const requestQuery = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn()
      .mockResolvedValueOnce({ data: { organizationId: "org", unitId: "unit", propertyId: "property" } })
      .mockResolvedValueOnce({ data: { organizationId: "org", unitId: null, propertyId: "property" } }),
  };
  const relatedQuery = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue({ data: [], error: null }),
  };
  from.mockImplementation((table) => table === "MaintenanceRequest" ? requestQuery : relatedQuery);
  adminFrom.mockImplementation((table) => ({
    select: vi.fn().mockReturnThis(),
    in: vi.fn().mockResolvedValue({ data: [table === "Unit" ? unit : property] }),
  }));
  expect(await getMyMaintenanceRequest("person", "unit-case")).toMatchObject({ unit, property });
  expect(await getMyMaintenanceRequest("person", "common-case")).toMatchObject({ unit: null, property });
  expect(requestQuery.eq).toHaveBeenCalledWith("personId", "person");
});
