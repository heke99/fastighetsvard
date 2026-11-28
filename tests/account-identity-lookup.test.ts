import { expect, it, vi } from "vitest";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from }) }));
import { findExistingAccountIdentity } from "@/lib/repositories/account-lookups";

it("escapes underscored addresses, normalizes case and queries both identity sources", async () => {
  const userQuery = {
    select: vi.fn().mockReturnThis(), ilike: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: null }),
  };
  const personQuery = {
    ...userQuery, ilike: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: { id: "person" } }),
  };
  from.mockImplementation((table) => table === "User" ? userQuery : personQuery);
  expect(await findExistingAccountIdentity(" A_B@Example.Invalid ")).toEqual({ hasUser: false, hasPerson: true });
  expect(from.mock.calls).toEqual([["User"], ["Person"]]);
  expect(userQuery.ilike).toHaveBeenCalledWith("email", "a\\_b@example.invalid");
  expect(personQuery.ilike).toHaveBeenCalledWith("email", "a\\_b@example.invalid");
});
