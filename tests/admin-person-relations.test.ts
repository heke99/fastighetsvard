import { describe, expect, it, vi } from "vitest";
import { getAdminDashboardPropertyOverview, getAdminDashboardMetrics, listAdminApplications, listAdminContracts, listAdminListings, listAdminPersons, listAdminUnits, listAdminUsersAndRoles } from "@/lib/repositories/admin-records";
import { audit } from "@/lib/audit";
import { getCurrentUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: vi.fn() }));

function mockRows(relatedRows: Record<string, ({ id: string } & Record<string, unknown>)[]>) {
  const from = vi.fn((table: string) => {
    const rows = relatedRows[table] ?? [];
    let afterId = "";
    let maxRows = rows.length;
    const query = {
      select: () => query,
      eq: vi.fn(() => query),
      is: () => query,
      in: vi.fn(() => query),
      not: vi.fn(() => query),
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
  vi.mocked(createAdminClient).mockReturnValue({ from, rpc: vi.fn().mockResolvedValue({ data: null, error: { code: "PGRST202" } }) } as unknown as ReturnType<typeof createAdminClient>);
  return from;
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

it("keeps all application members and contract parties at the server row cap", async () => {
  mockRows({
    Application: [{ id: "application" }],
    ApplicationMember: [
      { id: "01", applicationId: "application", personId: "a" },
      { id: "02", applicationId: "application", personId: "b" },
    ],
    Contract: [{ id: "contract" }],
    ContractParty: [
      { id: "01", contractId: "contract", personId: "a" },
      { id: "02", contractId: "contract", personId: "b" },
    ],
    Person: [{ id: "a" }, { id: "b", firstName: "Private", protectedIdentity: true }],
  });

  const { applications } = await listAdminApplications("org", { limit: 50, offset: 0, propertyIds: null });
  const { items } = await listAdminContracts("org");
  expect(applications[0].members.map((member: { person: unknown }) => member.person)).toMatchObject([
    { id: "a" }, { id: "b", firstName: "Skyddad" },
  ]);
  expect(items[0].parties.map((party: { person: unknown }) => party.person)).toMatchObject([
    { id: "a" }, { id: "b", firstName: "Skyddad" },
  ]);
});

it("keeps later current contracts and tenant records in the unit list at the server row cap", async () => {
  const from=mockRows({
    Unit: [{ id: "unit" }],
    admin_current_unit_contracts: [
      { id: "01", unitId: "unit" },
      { id: "02", unitId: "unit" },
    ],
    ContractParty: [
      { id: "01", contractId: "01", personId: "a", role: "TENANT" },
      { id: "02", contractId: "02", personId: "b", role: "CO_TENANT" },
    ],
    Person: [{ id: "a" }, { id: "b", firstName: "Private", protectedIdentity: true }],
  });

  const { units } = await listAdminUnits("org");
  const unitQuery=from.mock.results.find((_,i)=>from.mock.calls[i][0]==="Unit")?.value;
  expect(unitQuery?.in).toHaveBeenCalledWith("type",["APARTMENT","STUDENT","SHORT_TERM","COMMERCIAL","OFFICE","RETAIL","WAREHOUSE"]);
  expect(unitQuery?.not).toHaveBeenCalledWith("status","in","(FOR_SALE,BIDDING,SOLD)");
  expect(from.mock.calls).not.toContainEqual(["Contract"]);
  expect(units[0].contracts).toMatchObject([
    { id: "01", parties: [{ person: { id: "a" } }] },
    { id: "02", parties: [{ person: { id: "b", firstName: "Skyddad" } }] },
  ]);
});

it("uses the authenticated public-opening projection for the dashboard count and the filtered worklist", async () => {
  const sessionFrom = mockRows({ admin_units_open_for_application: [{ id: "open", status: "RENTED" }] });
  vi.mocked(createServerSupabaseClient).mockResolvedValue({ from: sessionFrom } as unknown as Awaited<ReturnType<typeof createServerSupabaseClient>>);
  vi.mocked(getCurrentUser).mockResolvedValue({ organizationId: "org", permissions: ["units:read"] } as Awaited<ReturnType<typeof getCurrentUser>>);
  mockRows({ Unit: [{ id: "open" }, { id: "closed", status: "PUBLISHED" }] });

  const { availableUnits, totalUnits } = await getAdminDashboardMetrics("org");
  const { units, total } = await listAdminUnits("org", "available", 1, { propertyId: "property" });

  expect(availableUnits).toBe(1);
  expect(totalUnits).toBe(2);
  expect(total).toBe(1);
  expect(units).toMatchObject([{ id: "open", status: "RENTED" }]);
  expect(sessionFrom.mock.calls).toEqual([["admin_units_open_for_application"], ["admin_units_open_for_application"]]);
  expect(sessionFrom.mock.results[1].value.eq).toHaveBeenCalledWith("propertyId", "property");
});

it("hydrates later staff accounts and role names without exposing another organization's names", async () => {
  mockRows({
    api_customer_catalog: [{ id: "person-a" }, { id: "person-b" }],
    User: [{ id: "user-a", personId: "person-a" }, { id: "user-b", personId: "person-b" }],
    UserRole: [
      { id: "01", userId: "user-a", roleId: "global" },
      { id: "02", userId: "user-b", roleId: "local" },
      { id: "03", userId: "user-b", roleId: "other" },
    ],
    Role: [
      { id: "global", organizationId: null, name: "Global" },
      { id: "local", organizationId: "org", name: "Local" },
      { id: "other", organizationId: "other-org", name: "Private" },
    ],
  });

  const { persons } = await listAdminPersons("org", undefined, 0, 50);
  expect(persons[0].user.staffRoles).toMatchObject([{ role: { name: "Global" } }]);
  expect(persons[1].user.staffRoles).toMatchObject([
    { role: { name: "Local" } }, { role: null },
  ]);
});

it("pages the person list's active tenancy relations with scoped contract and unit joins", async () => {
  const from = mockRows({
    api_customer_catalog: [{ id: "person" }],
    ContractParty: [
      { id: "01", personId: "person", contractId: "first", contract: { id: "first", unit: { address: "A" } } },
      { id: "02", personId: "person", contractId: "second", contract: { id: "second", unit: null } },
    ],
  });

  const { persons } = await listAdminPersons("org", undefined, 0, 50);
  expect(persons[0].contractParties).toMatchObject([
    { contract: { id: "first", unit: { address: "A" } } },
    { contract: { id: "second", unit: null } },
  ]);
  const queries = from.mock.results.filter((_, index) => from.mock.calls[index][0] === "ContractParty");
  expect(queries).toHaveLength(3);
  for (const { value } of queries) {
    expect(value.eq).toHaveBeenCalledWith("contract.organizationId", "org");
    expect(value.eq).toHaveBeenCalledWith("contract.status", "ACTIVE");
    expect(value.eq).toHaveBeenCalledWith("contract.current_tenancy", true);
    expect(value.eq).toHaveBeenCalledWith("contract.unit.organizationId", "org");
  }
});

it("loads all listing media across the server cap and keeps display order", async () => {
  const older = "2026-01-01T00:00:00";
  const newer = "2026-02-01T00:00:00";
  mockRows({
    Listing: [{ id: "listing", unitId: "unit" }],
    Unit: [{ id: "unit" }],
    UnitMedia: [
      { id: "01", unitId: "unit", sortOrder: 2, createdAt: older },
      { id: "02", unitId: "unit", sortOrder: 1, createdAt: newer },
      { id: "03", unitId: "unit", sortOrder: 1, createdAt: older },
      { id: "04", unitId: "unit", sortOrder: 1, createdAt: older },
    ],
  });

  const { listings } = await listAdminListings("org", undefined, 0, 50, null, null);

  expect(listings[0].unit.media.map((row: { id: string }) => row.id)).toEqual(["03", "04", "02", "01"]);
  expect(listings[0].unit.media[0]).not.toHaveProperty("createdAt");
});

it("uses an audited separate catalog only for organization-wide superadmins", async () => {
  const from = mockRows({admin_protected_person_catalog:[{id:"synthetic",protectedIdentity:true}]});
  const actor = {id:"actor",organizationId:"org",roleSlugs:["superadmin"],permissions:["*"]};
  const user = vi.mocked(getCurrentUser);
  for (const invalid of [{...actor,organizationId:"other"}, {...actor,roleSlugs:["caretaker"]}, {...actor,permissions:[]}]) {
    user.mockResolvedValueOnce(invalid as unknown as Awaited<ReturnType<typeof getCurrentUser>>);
    expect((await listAdminPersons("org", undefined, 0, 50, true)).persons).toEqual([]);
  }
  expect(from).not.toHaveBeenCalled();
  user.mockResolvedValue(actor as unknown as Awaited<ReturnType<typeof getCurrentUser>>);
  vi.mocked(audit).mockRejectedValueOnce(new Error("audit failed"));
  await expect(listAdminPersons("org", undefined, 0, 50, true)).rejects.toThrow("audit failed");
  expect(from).not.toHaveBeenCalled();
  const result = await listAdminPersons("org", undefined, 0, 50, true);
  expect(result.persons).toMatchObject([{id:"synthetic",protectedIdentity:true}]);
  expect(audit).toHaveBeenCalledWith({organizationId:"org",userId:"actor",action:"protected_person_list",entityType:"person"});
  expect(from.mock.results[0].value.eq).toHaveBeenCalledWith("organizationId","org");
  expect(from.mock.results[0].value.eq).toHaveBeenCalledWith("protectedIdentity",true);
});

it.each([1, 3])("reads complete property choices under a one-row server cap (%i properties)", async size => {
  vi.mocked(getCurrentUser).mockResolvedValue({ organizationId: "org", permissions: ["properties:read"] } as NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>);
  const properties = Array.from({ length: size }, (_, i) => ({ id: String(i), name: "Test " + i }));
  const from = mockRows({ Property: properties });
  expect((await getAdminDashboardPropertyOverview("org"))?.properties).toEqual(properties);
  expect(from.mock.calls.length).toBe(size === 1 ? 1 : size + 1);
  expect(from.mock.results[0].value.eq).toHaveBeenCalledWith("organizationId", "org");
});
