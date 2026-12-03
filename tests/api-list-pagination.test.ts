import { expect, it, vi } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { listOrganizationRecords } from "@/lib/repositories/api-records";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

const input = {
  table: "Payment", columns: "id,paidAt", organizationId: "fixture-org", skip: 2, take: 1,
  order: { column: "paidAt", ascending: false },
  filters: [{ column: "paidAt", operator: "lt" as const, value: "2026-03-20T00:00:00.000Z" }],
};

function mockQueries(page: { count: number | null; error: { code: string } | null }, recount?: { count: number | null; error: { code: string } | null }) {
  const pageQuery = {
    eq: vi.fn().mockReturnThis(), filter: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({ ...page, data: null }),
  };
  const countQuery = Object.assign(Promise.resolve(recount), {
    eq: vi.fn().mockReturnThis(), filter: vi.fn().mockReturnThis(),
  });
  const select = vi.fn().mockReturnValueOnce(pageQuery).mockReturnValueOnce(countQuery);
  vi.mocked(createAdminClient).mockReturnValue({ from: (() => ({ select })) } as unknown as ReturnType<typeof createAdminClient>);
  return { select, pageQuery, countQuery };
}

it.each([0, 2])("returns an empty page with exact total %i when PGRST103 has no count", async (count) => {
  const { select, pageQuery, countQuery } = mockQueries({ count: null, error: { code: "PGRST103" } }, { count, error: null });
  await expect(listOrganizationRecords(input)).resolves.toEqual({ items: [], total: count });
  expect(select).toHaveBeenNthCalledWith(2, "id,paidAt", { count: "exact", head: true });
  expect(countQuery.eq.mock.calls).toEqual(pageQuery.eq.mock.calls);
  expect(countQuery.filter.mock.calls).toEqual(pageQuery.filter.mock.calls);
  expect(pageQuery.eq).toHaveBeenCalledWith("organizationId", "fixture-org");
  expect(pageQuery.filter).toHaveBeenCalledWith("paidAt", "lt", "2026-03-20T00:00:00.000Z");
  expect(pageQuery.range).toHaveBeenCalledWith(2, 2);
});

it("uses the upstream exact count if it is already present on PGRST103", async () => {
  const { select } = mockQueries({ count: 2, error: { code: "PGRST103" } });
  await expect(listOrganizationRecords(input)).resolves.toEqual({ items: [], total: 2 });
  expect(select).toHaveBeenCalledTimes(1);
});

it("does not report a database error or missing recount as an empty result", async () => {
  mockQueries({ count: null, error: { code: "57014" } });
  await expect(listOrganizationRecords(input)).rejects.toThrow("57014");
  mockQueries({ count: null, error: { code: "PGRST103" } }, { count: null, error: null });
  await expect(listOrganizationRecords(input)).rejects.toThrow("missing_count");
});
