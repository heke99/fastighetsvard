import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const mocks = vi.hoisted(() => ({ user: vi.fn(), from: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: mocks.from }) }));
import { adminSearchPattern, parseAdminSearchKind } from "@/lib/admin-search";
import { searchAdminRecords } from "@/lib/repositories/admin-search";
import { GET } from "@/app/admin/annonser/objektsok/route";

function query(result: object = { data: [], count: 0, error: null }) {
  const value: Record<string, any> = {};
  for (const method of ["select", "eq", "in", "or", "order", "range"]) value[method] = vi.fn(() => value);
  value.then = (resolve: (result: object) => unknown) => Promise.resolve(result).then(resolve);
  return value;
}
const actor = (permissions: string[] = []) => ({ id: "actor", organizationId: "org-a", permissions, propertyPermissions: [], roleSlugs: ["custom"] });
beforeEach(() => { vi.clearAllMocks(); mocks.user.mockResolvedValue(actor()); });

describe("global search boundary", () => {
  it("does no data reads for anonymous users, short terms, or missing permission", async () => {
    mocks.user.mockResolvedValueOnce(null);
    expect(await searchAdminRecords("someone")).toEqual([]);
    mocks.user.mockResolvedValueOnce(actor(["*"]));
    expect(await searchAdminRecords("x")).toEqual([]);
    expect(await searchAdminRecords("someone")).toEqual([]);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("queries only permitted resources and scopes the entire result/count", async () => {
    const q = query({ data: [{ id: "p", name: "Parken", address: "Parkgatan", city: "Stad" }], count: 65, error: null });
    mocks.from.mockReturnValue(q); mocks.user.mockResolvedValue(actor(["properties:read"]));
    const result = await searchAdminRecords("Park", "properties", 2);
    expect(mocks.from).toHaveBeenCalledTimes(1); expect(mocks.from).toHaveBeenCalledWith("Property");
    expect(q.eq).toHaveBeenCalledWith("organizationId", "org-a"); expect(q.range).toHaveBeenCalledWith(50, 99);
    expect(result[0].total).toBe(65); expect(result[0].items[0].href).toBe("/admin/fastigheter?fastighet=p");
  });
  it("enforces assigned property scope for listing search", async () => {
    const q = query(); mocks.from.mockReturnValue(q);
    mocks.user.mockResolvedValue({ ...actor(), propertyPermissions: [{ propertyId: "property-a", permissions: ["listings:read"] }] });
    await searchAdminRecords("hem");
    expect(mocks.from).toHaveBeenCalledTimes(1); expect(mocks.from).toHaveBeenCalledWith("Listing");
    expect(q.in).toHaveBeenCalledWith("scopeUnit.propertyId", ["property-a"]);
  });
  it("never searches protected identities, including for an owner", async () => {
    const q = query(); mocks.from.mockReturnValue(q); mocks.user.mockResolvedValue(actor(["*"]));
    await searchAdminRecords("test", "persons");
    expect(q.eq).toHaveBeenCalledWith("protectedIdentity", false);
    expect(q.eq).toHaveBeenCalledWith("organizationId", "org-a");
  });
  it.each(["maintenance", "workorders"] as const)("uses typed numeric search for %s", async kind => {
    const q = query(); mocks.from.mockReturnValue(q); mocks.user.mockResolvedValue(actor([`${kind}:read`]));
    await searchAdminRecords("#23", kind);
    expect(q.eq).toHaveBeenCalledWith(kind === "maintenance" ? "requestNumber" : "orderNumber", 23);
    expect(q.or).not.toHaveBeenCalled();
  });
  it("treats punctuation and wildcard characters as literal search data", () => {
    expect(adminSearchPattern("10%_")).toBe('"%10\\%\\_%"');
    expect(adminSearchPattern('x",organizationId.eq.other')).toBe('"%x\\",organizationId.eq.other%"');
    expect(parseAdminSearchKind("__proto__")).toBeUndefined();
    expect(parseAdminSearchKind("persons")).toBe("persons");
  });
});

describe("authorized paged unit picker", () => {
  const request = (query = "") => new NextRequest(`http://localhost/admin/annonser/objektsok${query}`);
  it("denies anonymous and read-only staff before querying inventory", async () => {
    mocks.user.mockResolvedValueOnce(null);
    expect((await GET(request())).status).toBe(401);
    mocks.user.mockResolvedValueOnce(actor(["listings:read"]));
    expect((await GET(request())).status).toBe(403);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("searches the whole allowed inventory with stable server pagination", async () => {
    const q = query({ data: [{ id: "u", unitNumber: "2001", address: "Parkgatan", city: "Stad", rent: 9500, price: null }], count: 1200, error: null });
    mocks.from.mockReturnValue(q);
    mocks.user.mockResolvedValue({ ...actor(), propertyPermissions: [{ propertyId: "p", permissions: ["listings:create"] }] });
    const response = await GET(request("?q=Park&sida=3"));
    expect(response.status).toBe(200); expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(q.eq).toHaveBeenCalledWith("organizationId", "org-a"); expect(q.in).toHaveBeenCalledWith("propertyId", ["p"]);
    expect(q.range).toHaveBeenCalledWith(100, 149); expect(q.order.mock.calls).toEqual([["unitNumber"], ["id"]]);
    const data = await response.json(); expect(data.total).toBe(1200); expect(data.items[0].rent).toBe("9500");
  });
  it("returns a recoverable error without backend details", async () => {
    mocks.from.mockReturnValue(query({ data: null, error: { code: "private_backend_code", message: "secret" } }));
    mocks.user.mockResolvedValue(actor(["listings:create"]));
    const response = await GET(request()); expect(response.status).toBe(503); expect(await response.text()).not.toContain("secret");
  });
});
