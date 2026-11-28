import { describe, expect, it, vi } from "vitest";
import { listAdminPersons } from "@/lib/repositories/admin-records";
import { createAdminClient } from "@/lib/supabase/admin";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({}));
vi.mock("@/lib/audit", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

describe("admin person relations", () => {
  it("reads later pages and keeps the most recent invitation for each person", async () => {
    const relatedRows = {
      api_customer_catalog: [{ id: "first-person" }, { id: "second-person" }],
      PersonRole: [
        { id: "1", personId: "first-person", role: "APPLICANT" },
        { id: "2", personId: "second-person", role: "TENANT" },
      ],
      Invitation: [
        { id: "1", personId: "first-person", createdAt: "2026-01-01T00:00:00Z" },
        { id: "2", personId: "second-person", createdAt: "2026-01-02T00:00:00Z" },
        { id: "3", personId: "first-person", createdAt: "2026-01-03T00:00:00Z" },
      ],
      ExternalReference: [
        { id: "1", personId: "first-person", externalId: "first" },
        { id: "2", personId: "second-person", externalId: "second" },
      ],
    };
    const from = vi.fn((table: keyof typeof relatedRows) => {
      const rows = relatedRows[table] ?? [];
      let afterId = "";
      let maxRows = rows.length;
      const query = {
        select: () => query,
        eq: () => query,
        in: () => query,
        order: () => query,
        range: () => query,
        gt: (_column: string, id: string) => { afterId = id; return query; },
        limit: () => { maxRows = 1; return query; },
        then: (resolve: (result: unknown) => void) => resolve({
          data: rows.filter((row) => row.id > afterId).slice(0, maxRows),
          error: null,
          count: rows.length,
        }),
      };
      return query;
    });
    vi.mocked(createAdminClient).mockReturnValue({ from } as unknown as ReturnType<typeof createAdminClient>);

    const { persons, total } = await listAdminPersons("org", undefined, 0, 50);

    expect(total).toBe(2);
    expect(persons[0].invitations.map((row: { id: string }) => row.id)).toEqual(["3"]);
    expect(persons[1].invitations.map((row: { id: string }) => row.id)).toEqual(["2"]);
    expect(persons[1].roles).toMatchObject([{ role: "TENANT" }]);
    expect(persons[1].externalReferences).toMatchObject([{ externalId: "second" }]);
  });
});
