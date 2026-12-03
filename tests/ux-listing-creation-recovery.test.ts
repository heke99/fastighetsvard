import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ permission: vi.fn(), scope: vi.fn(), target: vi.fn(), rpc: vi.fn(), unit: vi.fn(),
  tickets: vi.fn(), finalize: vi.fn(), ownedListing: vi.fn(), prepare: vi.fn(), revalidate: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireOperationalPermission: mocks.permission, AuthError: class AuthError extends Error {} }));
vi.mock("@/lib/permissions", async (original) => ({ ...await original<typeof import("@/lib/permissions")>(), propertyScopeForPermission: mocks.scope }));
vi.mock("@/lib/repositories/operational-property", () => ({ listingTargetInScope: mocks.target }));
vi.mock("@/lib/repositories/listing-media", () => ({ uploadListingMedia: mocks.finalize, getOwnedListingForMedia: mocks.ownedListing }));
vi.mock("@/lib/repositories/listing-media-staging", async (original) => ({ ...await original<typeof import("@/lib/repositories/listing-media-staging")>(), readStagedListingMedia: mocks.tickets, prepareListingMediaUploads: mocks.prepare }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.rpc, from: () => {
  const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: mocks.unit };
  return query;
} }) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));

import { createListingAction, uploadListingMediaAction } from "@/app/admin/actions";
import { createListingRecord } from "@/lib/repositories/admin-operations";

const operationId = "12345678-1234-4234-8234-123456789abc";
const actor = { id: "actor", organizationId: "org" };
const media = [
  { id: "image", name: "same.png", kind: "IMAGE", size: 8, type: "image/png" },
  { id: "plan", name: "same.png", kind: "FLOORPLAN", size: 8, type: "image/png" },
];
function form(overrides: Record<string, string> = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries({ operationId, unitId: "unit", title: "Ljus lägenhet", description: "En fullständig beskrivning.", category: "RENTAL", rent: "", ...overrides })) data.set(key, value);
  return data;
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.permission.mockResolvedValue(actor);
  mocks.scope.mockReturnValue(["property"]);
  mocks.target.mockResolvedValue(true);
  mocks.unit.mockResolvedValue({ data: { id: "unit", unitNumber: "001", rent: 9000, price: null, availableFrom: "2027-01-01" }, error: null });
  mocks.rpc.mockResolvedValue({ data: { id: "listing", slug: "ljus-lagenhet-001" }, error: null });
  mocks.tickets.mockReturnValue(media);
  mocks.finalize.mockResolvedValue({ uploaded: 2, failed: [], uploadedIds: ["image", "plan"], failedIds: [] });
  mocks.ownedListing.mockResolvedValue({ id: "listing", slug: "ljus-lagenhet-001", unitId: "unit" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("listing creation recovery boundary", () => {
  it("passes the stable operation and raw intention to the canonical atomic command", async () => {
    expect(await createListingAction({ status: "idle" }, form())).toMatchObject({ status: "success", data: { listingId: "listing", uploadedIds: ["image", "plan"], failedIds: [] } });
    expect(mocks.permission).toHaveBeenCalledWith("listings", "create");
    expect(mocks.target).toHaveBeenCalledWith("org", ["property"], { unitId: "unit" });
    expect(mocks.rpc).toHaveBeenCalledWith("create_admin_listing_once", expect.objectContaining({
      p_organization_id: "org", p_actor_user_id: "actor", p_operation_id: operationId, p_unit_id: "unit", p_slug: "ljus-lagenhet-001",
      p_values: expect.objectContaining({ title: "Ljus lägenhet", category: "RENTAL", rent: undefined }),
    }));
    expect(mocks.rpc.mock.calls[0][1].p_values.rent).toBeUndefined();
  });
  it("requires a valid operation before reading tickets or invoking creation", async () => {
    expect(await createListingAction({ status: "idle" }, form({ operationId: "" }))).toMatchObject({ status: "error" });
    expect(mocks.tickets).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("never creates a listing outside the current property scope", async () => {
    mocks.target.mockResolvedValue(false);
    expect(await createListingAction({ status: "idle" }, form())).toMatchObject({ status: "error", message: "Objektet hittades inte." });
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.finalize).not.toHaveBeenCalled();
  });
  it("does not treat a pre-command validation failure as an uncertain creation", async () => {
    const result = await createListingAction({ status: "idle" }, form({ moveInDate: "2027-02-30" }));
    expect(result.status).toBe("error");
    expect(result.data?.retrySameRequest).not.toBe(true);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("requires an identical retry after a lost create-command response", async () => {
    mocks.rpc.mockRejectedValueOnce(new Error("Connection closed"));
    expect(await createListingAction({ status: "idle" }, form())).toMatchObject({ status: "error", data: { retrySameRequest: true } });
    expect(mocks.finalize).not.toHaveBeenCalled();
    expect(await createListingAction({ status: "error" }, form())).toMatchObject({ status: "success", data: { listingId: "listing" } });
    expect(mocks.rpc.mock.calls.map(([, args]) => args.p_operation_id)).toEqual([operationId, operationId]);
    expect(mocks.rpc.mock.calls[1][1].p_values).toEqual(mocks.rpc.mock.calls[0][1].p_values);
  });
  it("preserves the operation and raw values while trying another slug after a unique collision", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "23505", message: "duplicate slug" } });
    await createListingRecord({ organizationId: "org", actorUserId: "actor", operationId, unitId: "unit", baseSlug: "annons", values: { title: "Annons" } });
    expect(mocks.rpc.mock.calls.map(([, args]) => args.p_slug)).toEqual(["annons-001", "annons-001-2"]);
    expect(mocks.rpc.mock.calls.map(([, args]) => args.p_operation_id)).toEqual([operationId, operationId]);
    expect(mocks.rpc.mock.calls[1][1].p_values).toEqual({ title: "Annons" });
  });
  it("never retries a changed fingerprint as if it were a slug collision", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "23505", message: "idempotency_key_reused_with_different_request" } });
    expect(await createListingAction({ status: "idle" }, form())).toMatchObject({ status: "error", message: expect.stringContaining("andra uppgifter") });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
  it("returns exact failed IDs when two files have the same filename", async () => {
    mocks.finalize.mockResolvedValue({ uploaded: 1, failed: ["same.png"], uploadedIds: ["image"], failedIds: ["plan"] });
    expect(await createListingAction({ status: "idle" }, form())).toMatchObject({ status: "success", data: { listingId: "listing", failedFiles: ["same.png"], uploadedIds: ["image"], failedIds: ["plan"] } });
  });
  it("passes on invalid image IDs without discarding the confirmed draft", async () => {
    mocks.finalize.mockResolvedValue({ uploaded: 1, failed: ["same.png"], uploadedIds: ["image"], failedIds: ["plan"], invalidImageIds: ["plan"] });
    expect(await createListingAction({ status: "idle" }, form())).toMatchObject({ status: "success", data: { listingId: "listing", uploadedIds: ["image"], failedIds: ["plan"], invalidImageIds: ["plan"] } });
  });
  it("keeps the confirmed draft receipt even if media finalization throws", async () => {
    mocks.finalize.mockRejectedValue(new Error("Storage unavailable"));
    expect(await createListingAction({ status: "idle" }, form())).toMatchObject({ status: "success", data: { listingId: "listing", uploadedIds: [], failedIds: ["image", "plan"] } });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
  it("keeps an existing-listing partial upload tied to update permission and an exact manifest", async () => {
    mocks.finalize.mockResolvedValue({ uploaded: 1, failed: ["same.png"], uploadedIds: ["plan"], failedIds: ["image"] });
    expect(await uploadListingMediaAction({ status: "idle" }, form({ listingId: "listing" }))).toMatchObject({ status: "success", data: { uploadedIds: ["plan"], failedIds: ["image"] } });
    expect(mocks.permission).toHaveBeenCalledWith("listings", "update");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("returns the failed manifest even when no existing-listing upload succeeds", async () => {
    mocks.finalize.mockResolvedValue({ uploaded: 0, failed: ["same.png", "same.png"], uploadedIds: [], failedIds: ["image", "plan"] });
    expect(await uploadListingMediaAction({ status: "idle" }, form({ listingId: "listing" }))).toMatchObject({ status: "error", data: { uploadedIds: [], failedIds: ["image", "plan"] } });
  });
});
