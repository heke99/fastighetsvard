import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createUnitRecord } from "@/lib/repositories/admin-operations";
import { getImportUnitState } from "@/lib/repositories/tenant-import-records";
import { contractUnitChoices } from "@/lib/repositories/contract-unit-choices";
import { searchAdminRecords } from "@/lib/repositories/admin-search";
import { GET } from "@/app/admin/annonser/objektsok/route";

const db = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => ({ organizationId: "org", permissions: ["*"] }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db }));

const units = ["house-a", "house-b"].map(propertyId => ({
  id: "unit-" + propertyId, propertyId, unitNumber: "1001", address: "Testvägen 1", city: "Staden", status: "NOT_PUBLISHED",
}));
function query(data: unknown) {
  const builder: Record<string, any> = {};
  for (const method of ["select", "eq", "in", "or", "order", "range", "limit", "maybeSingle"]) {
    builder[method] = vi.fn(() => builder);
  }
  builder.then = (resolve: (response: object) => unknown) => Promise.resolve({ data, count: units.length, error: null }).then(resolve);
  return builder;
}
beforeEach(() => vi.resetAllMocks());

describe("K03 local unit numbers", () => {
  it("uses organization, property and number on creation and handles a racing insert", async () => {
    const unit = query(null);
    db.from.mockReturnValueOnce(query({ id: "house-b" })).mockReturnValueOnce(unit);
    db.rpc.mockResolvedValue({ error: { code: "23505" } });
    const result = await createUnitRecord({ actorUserId: "actor", organizationId: "org", propertyId: "house-b", unitNumber: "1001", values: {} });
    expect(unit.eq).toHaveBeenCalledWith("organizationId", "org");
    expect(unit.eq).toHaveBeenCalledWith("propertyId", "house-b");
    expect(unit.eq).toHaveBeenCalledWith("unitNumber", "1001");
    expect(result.status).toBe("unit_exists");
  });
  it("refuses ambiguous legacy lookups without selecting the first contract", async () => {
    db.from.mockReturnValueOnce(query(units));
    await expect(getImportUnitState("org", "1001")).rejects.toThrow("fastighets-ID");
    expect(db.from).toHaveBeenCalledTimes(1);
  });
  it("distinguishes identical numbers and addresses in contract, listing and search results", async () => {
    const inventory = query(units);
    db.from.mockReturnValue(inventory);
    const contract = await contractUnitChoices("1001");
    const listing = await (await GET(new NextRequest("https://example.invalid/admin/annonser/objektsok?q=1001"))).json();
    const [search] = await searchAdminRecords("1001", "units");
    for (const [index, unit] of units.entries()) {
      expect(contract.items[index].label).toContain(unit.propertyId);
      expect(listing.items[index].label).toContain(unit.propertyId);
      expect(search.items[index].description).toContain(unit.propertyId);
    }
    for (const [fields] of inventory.select.mock.calls) expect(fields).toContain("propertyId");
  });
});
