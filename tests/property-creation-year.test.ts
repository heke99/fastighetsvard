import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ permission: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requirePermission: mocks.permission, AuthError: class AuthError extends Error {} }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { createPropertyAction } from "@/app/admin/actions";

const idle = { status: "idle" as const };
const operationId = "12345678-1234-4234-8234-123456789abc";
function propertyForm(year: string, overrides: Record<string, string> = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries({ operationId, name: "Huset", address: "Gatan 1", city: "Staden", yearBuilt: year, ...overrides })) form.set(key, value);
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
    expect(mocks.rpc).toHaveBeenLastCalledWith("create_admin_property_once", expect.objectContaining({
      p_operation_id: operationId, p_values: expect.objectContaining({ yearBuilt: value }),
    }));
  }
});

it("keeps the operation fixed when the first response is lost and returns the confirmed property ID", async () => {
  mocks.rpc.mockRejectedValueOnce(new Error("Connection closed"));
  const fields = { name: " Huset ", postalCode: " 592 30 ", energyClass: " F ", publiclyListed: "1" };
  expect(await createPropertyAction(idle, propertyForm("1980", fields))).toMatchObject({ status: "error", data: { retrySameRequest: true } });
  expect(await createPropertyAction(idle, propertyForm("1980", fields))).toMatchObject({ status: "success", data: { propertyId: "property" } });
  expect(mocks.rpc.mock.calls[0]).toEqual(mocks.rpc.mock.calls[1]);
  expect(mocks.rpc).toHaveBeenLastCalledWith("create_admin_property_once", expect.objectContaining({
    p_organization_id: "org", p_actor_user_id: "owner", p_operation_id: operationId,
    p_values: expect.objectContaining({ name: "Huset", postalCode: "592 30", energyClass: "F", publiclyListed: true }),
  }));
});

it("rejects blank required identity fields and submissions without an operation ID", async () => {
  expect(await createPropertyAction(idle, propertyForm("", { name: "   ", address: "\t", city: "\n" }))).toMatchObject({
    status: "error", fieldErrors: { name: ["Namn krävs."], address: ["Adress krävs."], city: ["Ort krävs."] },
  });
  expect(await createPropertyAction(idle, propertyForm("", { operationId: "" }))).toMatchObject({ status: "error" });
  expect(mocks.rpc).not.toHaveBeenCalled();
});
