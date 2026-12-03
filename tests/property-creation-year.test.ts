import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ permission: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requirePermission: mocks.permission, AuthError: class AuthError extends Error {} }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { createPropertyAction } from "@/app/admin/actions";

const idle = { status: "idle" as const };
function propertyForm(year: string) {
  const form = new FormData();
  for (const [key, value] of Object.entries({ name: "Huset", address: "Gatan 1", city: "Staden", yearBuilt: year })) form.set(key, value);
  return form;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.permission.mockResolvedValue({ id: "owner", organizationId: "org" });
  mocks.rpc.mockResolvedValue({ data: { id: "property" }, error: null });
});

it("rejects out-of-range and malformed construction years before creating the property", async () => {
  for (const year of [String(new Date().getFullYear() + 2), "999", "1980.5", "1980abc"]) {
    expect(await createPropertyAction(idle, propertyForm(year))).toMatchObject({
      status: "error", fieldErrors: { yearBuilt: ["Ange ett giltigt fyrsiffrigt byggnadsår."] },
    });
  }
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("stores a valid construction year as a number and leaves an unknown year empty", async () => {
  for (const [year, value] of [[" 1980 ", 1980], ["", null]] as const) {
    expect(await createPropertyAction(idle, propertyForm(year))).toMatchObject({ status: "success" });
    expect(mocks.rpc).toHaveBeenLastCalledWith("create_audited_admin_catalog_record", expect.objectContaining({
      p_entity: "property", p_values: expect.objectContaining({ yearBuilt: value }),
    }));
  }
});
