import { describe, expect, it, vi } from "vitest";
import { listAdminPersons, listAdminUsersAndRoles } from "@/lib/repositories/admin-records";
import { createAdminClient } from "@/lib/supabase/admin";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({}));
vi.mock("@/lib/audit", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

function mockRows(relatedRows: Record<string, ({ id: string } & Record<string, unknown>)[]>) {
  const from = vi.fn((table: string) => {
    const rows = relatedRows[table] ?? [];
    let afterId = "";
    let maxRows = rows.length;
    const query = {
      select: () => query,
      eq: () => query,
      is: () => query,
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
}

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
    mockRows(relatedRows);

    const { persons, total } = await listAdminPersons("org", undefined, 0, 50);

    expect(total).toBe(2);
    expect(persons[0].invitations.map((row: { id: string }) => row.id)).toEqual(["3"]);
    expect(persons[1].invitations.map((row: { id: string }) => row.id)).toEqual(["2"]);
    expect(persons[1].roles).toMatchObject([{ role: "TENANT" }]);
    expect(persons[1].externalReferences).toMatchObject([{ externalId: "second" }]);
  });
});


it("hydrates later role assignments and permissions in staff administration", async () => {
  mockRows({
    User: [{ id: "user", personId: "person" }],
    Person: [{ id: "person" }],
    PersonRole: [
      { id: "01", personId: "person", role: "APPLICANT" },
      { id: "02", personId: "person", role: "TENANT" },
    ],
    UserRole: [
      { id: "01", userId: "user", roleId: "role", propertyId: "first" },
      { id: "02", userId: "user", roleId: "role", propertyId: "second" },
    ],
    Role: [{ id: "role", name: "Manager" }],
    RolePermission: [
      { id: "01", roleId: "role", permission: "units:read" },
      { id: "02", roleId: "role", permission: "units:write" },
    ],
  });

  const { users, roles } = await listAdminUsersAndRoles("org");

  expect(users[0].person.roles).toHaveLength(2);
  expect(users[0].userRoles).toHaveLength(2);
  expect(roles[0].permissions).toHaveLength(2);
});
