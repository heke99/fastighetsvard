import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ user: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.rpc }) }));
import { getRentalOccupancy } from "@/lib/repositories/rental-occupancy";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.mockResolvedValue({ id: "actor-a", organizationId: "org-a", permissions: ["reports:read"] });
});

it("obtains only the authenticated organization's shared summary with an explicit reference instant", async () => {
  const summary = { referenceDay: "2026-07-01", eligible: 4, occupied: 2, available: 1, vacant: 1, property: { id: "property-a", name: "Testfastighet" }, unitType: null };
  mocks.rpc.mockResolvedValue({ data: summary, error: null });
  expect(await getRentalOccupancy("property-a", new Date("2026-06-30T22:00:00Z"))).toEqual(summary);
  expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("rental_occupancy_summary", { p_organization_id: "org-a", p_actor_user_id: "actor-a", p_property_id: "property-a", p_unit_type: null, p_now: "2026-06-30T22:00:00.000Z" });
});

it("does not infer report access from operational or property-only permissions", async () => {
  for (const user of [null, { id: "actor-a", organizationId: "org-a", permissions: ["units:read"] }, { id: "actor-a", organizationId: "org-a", permissions: [], propertyPermissions: [{ propertyId: "property-a", permissions: ["reports:read"] }] }]) {
    mocks.user.mockResolvedValue(user);
    expect(await getRentalOccupancy("property-a")).toBeNull();
  }
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("fails closed on database authorization errors and never substitutes status counts", async () => {
  mocks.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "property_not_available" } });
  await expect(getRentalOccupancy("foreign-property")).rejects.toThrow("Avtalsbeläggningen kunde inte hämtas");
  mocks.rpc.mockResolvedValue({ data: null, error: null });
  await expect(getRentalOccupancy()).rejects.toThrow("Avtalsbeläggningen kunde inte hämtas");
});

it("retries a transient read once with unchanged scope and time", async () => {
  const summary = { referenceDay: "2026-07-01", eligible: 4, occupied: 2, available: 1, vacant: 1, property: null, unitType: null };
  mocks.rpc.mockResolvedValueOnce({ status: 0, error: { code: "" }, data: null })
    .mockResolvedValueOnce({ status: 200, error: null, data: summary });
  expect(await getRentalOccupancy()).toEqual(summary);
  expect(mocks.rpc).toHaveBeenCalledTimes(2);
  expect(mocks.rpc.mock.calls[0]).toEqual(mocks.rpc.mock.calls[1]);
});

it("never retries a denial and stops after two empty responses", async () => {
  mocks.rpc.mockResolvedValue({ status: 403, error: { code: "42501" }, data: null });
  await expect(getRentalOccupancy()).rejects.toThrow();
  expect(mocks.rpc).toHaveBeenCalledTimes(1);
  mocks.rpc.mockClear().mockResolvedValue({ status: 200, error: null, data: null });
  await expect(getRentalOccupancy()).rejects.toThrow();
  expect(mocks.rpc).toHaveBeenCalledTimes(2);
});
