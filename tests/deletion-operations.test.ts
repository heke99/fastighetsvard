import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteDraftListing, deleteProperty, deleteUnit } from "@/lib/repositories/deletion-operations";

const mock = vi.hoisted(() => ({ from: vi.fn(), owned: vi.fn(), count: vi.fn(), deleted: vi.fn(), deletes: vi.fn(), filters: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: mock.from }) }));

beforeEach(() => {
  vi.clearAllMocks();
  mock.owned.mockResolvedValue({ data: { id: "target", status: "DRAFT" }, error: null });
  mock.count.mockResolvedValue({ count: 0, error: null });
  mock.deleted.mockResolvedValue({ data: [{ id: "target" }], error: null });
  mock.from.mockImplementation((table: string) => {
    let kind = "owned";
    const query = {
      select: (_columns: string, options?: { head: boolean }) => {
        if (options?.head) kind = "count";
        return query;
      },
      eq: (column: string, value: string) => {
        mock.filters(table, kind, column, value);
        return query;
      },
      maybeSingle: () => mock.owned(),
      delete: () => { kind = "delete"; mock.deletes(table); return query; },
      then: (resolve: (v: unknown) => unknown, reject: (v: unknown) => unknown) =>
        (kind === "count" ? mock.count() : mock.deleted()).then(resolve, reject),
    };
    return query;
  });
});

const scenarios = [
  ["Property", () => deleteProperty({ propertyId: "target", organizationId: "org" })],
  ["Unit", () => deleteUnit({ unitId: "target", organizationId: "org" })],
  ["Listing", () => deleteDraftListing({ listingId: "target", organizationId: "org" })],
] as const;

describe.each(scenarios)("verified %s deletion", (table, run) => {
  it("reports deletion only with the exact receipt and organization scope", async () => {
    expect(await run()).toEqual({ deleted: true, blockers: [] });
    expect(mock.filters).toHaveBeenCalledWith(table, "delete", "id", "target");
    expect(mock.filters).toHaveBeenCalledWith(table, "delete", "organizationId", "org");
  });
  it("fails closed if a dependency count was not confirmed", async () => {
    mock.count.mockResolvedValueOnce({ count: null, error: null });
    await expect(run()).rejects.toThrow("Antalet beroenden");
    expect(mock.deletes).not.toHaveBeenCalled();
  });
  it("preserves records with a positive dependency count", async () => {
    mock.count.mockResolvedValueOnce({ count: 1, error: null });
    expect(await run()).toMatchObject({ deleted: false });
    expect(mock.deletes).not.toHaveBeenCalled();
  });
  it("rejects an ownership receipt for another record", async () => {
    mock.owned.mockResolvedValueOnce({ data: { id: "foreign", status: "DRAFT" }, error: null });
    await expect(run()).rejects.toThrow("identitet");
    expect(mock.deletes).not.toHaveBeenCalled();
  });
  it("does not claim success when a concurrent deletion removed the row", async () => {
    mock.deleted.mockResolvedValueOnce({ data: [], error: null });
    expect(await run()).toEqual({ deleted: false, blockers: [], notFound: true });
  });
  it.each([null, [{ id: "foreign" }], [{ id: "target" }, { id: "target" }]])("rejects an ambiguous deletion receipt", async data => {
    mock.deleted.mockResolvedValueOnce({ data, error: null });
    await expect(run()).rejects.toThrow("Borttagningen kunde inte verifieras");
  });
});
