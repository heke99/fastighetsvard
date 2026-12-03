import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  operational: vi.fn(), permission: vi.fn(), scope: vi.fn(), target: vi.fn(),
  rpc: vi.fn(), from: vi.fn(), revalidate: vi.fn(), caption: vi.fn(),
  AuthError: class AuthError extends Error {},
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ AuthError: mocks.AuthError, requireOperationalPermission: mocks.operational, requirePermission: mocks.permission }));
vi.mock("@/lib/permissions", () => ({ propertyScopeForPermission: mocks.scope }));
vi.mock("@/lib/repositories/operational-property", () => ({ listingTargetInScope: mocks.target }));
vi.mock("@/lib/repositories/media-operations", () => ({ updateUnitMediaCaption: mocks.caption }));
vi.mock("@/lib/repositories/listing-media", () => ({ detectImageMimeType: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.rpc, from: mocks.from }) }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));

import { updateListingAction, updatePropertyAction, updateUnitAction } from "@/app/admin/listing-edit-actions";
import { reorderListingMediaAction, updateListingMediaCaptionAction } from "@/app/admin/listing-media-actions";
import { detectImageMimeType } from "@/lib/repositories/listing-media";

const idle = { status: "idle" as const };
const actor = { id: "staff", organizationId: "org" };
const version = "2026-11-28T18:00:00.123456";
const nextVersion = "2026-11-28T18:00:01.987654";
const listingValues = {
  id: "listing", expectedUpdatedAt: version, title: "  Solig tvåa  ", description: "  Beskrivning  ",
  rent: "9 000", price: "", applicationDeadline: "2026-12-31", moveInDate: "2027-02-01",
  contactName: "  Förvaltare  ", contactEmail: "contact@example.invalid", contactPhone: "  0701234567  ",
};
function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}
function listing(overrides: Record<string, string> = {}) {
  return form({ ...listingValues, rent: "9000,50", ...overrides });
}
function order(expectedIds: unknown = ["a", "b"], mediaIds: unknown = ["b", "a"]) {
  return form({ unitId: "unit", expectedIds: JSON.stringify(expectedIds), mediaIds: JSON.stringify(mediaIds) });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.operational.mockResolvedValue(actor);
  mocks.permission.mockResolvedValue(actor);
  mocks.scope.mockReturnValue(["allowed-property"]);
  mocks.target.mockResolvedValue(true);
  mocks.rpc.mockResolvedValue({ data: { updatedAt: nextVersion }, error: null });
});

describe("versioned listing editor actions", () => {
  it("saves with the exact server version and actor, normalizes fields and returns the next version", async () => {
    expect(await updateListingAction(idle, listing())).toMatchObject({ status: "success", data: { updatedAt: nextVersion } });
    expect(mocks.operational).toHaveBeenCalledWith("listings", "update");
    expect(mocks.target).toHaveBeenCalledWith("org", ["allowed-property"], { listingId: "listing" });
    expect(mocks.rpc).toHaveBeenCalledWith("edit_listing_record_versioned", {
      p_organization_id: "org", p_user_id: "staff", p_record_type: "listing", p_record_id: "listing",
      p_values: {
        expectedUpdatedAt: version, title: "Solig tvåa", description: "Beskrivning", rent: 9000.5, price: null,
        applicationDeadline: "2026-12-31T22:59:59.999Z", moveInDate: "2027-02-01T00:00:00Z",
        contactName: "Förvaltare", contactEmail: "contact@example.invalid", contactPhone: "0701234567",
      },
    });
    expect(mocks.revalidate).toHaveBeenCalledWith("/admin/annonser");
  });
  it("does not inspect or mutate a listing when the actor lacks permission", async () => {
    mocks.operational.mockRejectedValue(new Error("Behörighet saknas."));
    expect(await updateListingAction(idle, listing())).toEqual({ status: "error", message: "Behörighet saknas." });
    expect(mocks.target).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("does not mutate a listing outside the authorized property scope", async () => {
    mocks.target.mockResolvedValue(false);
    expect(await updateListingAction(idle, listing())).toEqual({ status: "error", message: "Annonsen hittades inte." });
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it.each<Record<string, string>>([
    { expectedUpdatedAt: "" }, { expectedUpdatedAt: "yesterday" },
    { applicationDeadline: "2027-02-30" }, { moveInDate: "2027-02-30" },
    { rent: "1.234" }, { rent: "-100" }, { rent: "9 000" },
    { contactEmail: "invalid" }, { description: " " }, { title: "ab" }, { description: "För kort" }, { contactEmail: `${"a".repeat(190)}@example.invalid` },
  ])("rejects invalid submitted fields before scoped lookup or mutation (%j)", async (invalid) => {
    expect(await updateListingAction(idle, listing(invalid))).toMatchObject({ status: "error" });
    expect(mocks.target).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it.each(["PT409", "40001"])("reports a concurrent edit (%s) without acknowledging or revalidating a save", async (code) => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code, message: "stale_edit" } });
    const result = await updateListingAction(idle, listing());
    expect(result).toMatchObject({ status: "error", message: expect.stringContaining("Dina ändringar sparades inte") });
    expect(result.data).toBeUndefined();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it("shows the authoritative published-amount requirement", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "published_listing_amount_required" } });
    expect(await updateListingAction(idle, listing({ rent: "" }))).toMatchObject({ status: "error", message: expect.stringContaining("hyra eller försäljningspris") });
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it.each([null, false, {}, { updatedAt: 1 }])("does not accept a missing or malformed saved version (%j)", async (data) => {
    mocks.rpc.mockResolvedValue({ data, error: null });
    expect(await updateListingAction(idle, listing())).toMatchObject({ status: "error" });
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it("returns recoverable feedback when the server request rejects", async () => {
    mocks.rpc.mockRejectedValue(new Error("Anslutningen avbröts."));
    expect(await updateListingAction(idle, listing())).toEqual({ status: "error", message: "Anslutningen avbröts." });
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it("keeps unit writes on the same versioned command and normalizes an empty price", async () => {
    expect(await updateUnitAction(idle, form({ id: "unit", expectedUpdatedAt: version, address: " Gatan 1 ", city: "Staden", rent: "8500", price: "" }))).toMatchObject({ status: "success", data: { updatedAt: nextVersion } });
    expect(mocks.permission).toHaveBeenCalledWith("units", "update");
    expect(mocks.rpc).toHaveBeenCalledWith("edit_listing_record_versioned", expect.objectContaining({ p_record_type: "unit", p_values: { expectedUpdatedAt: version, address: "Gatan 1", city: "Staden", rent: 8500, price: null } }));
    expect(mocks.revalidate).toHaveBeenCalledWith("/admin/objekt");
  });
  it("keeps property edits versioned and does not introduce a storage write without a file", async () => {
    expect(await updatePropertyAction(idle, form({ id: "property", expectedUpdatedAt: version, name: "Huset", address: "Gatan 1", city: "Staden", photoUrl: "", designation: "", yearBuilt: "1980", publiclyListed: "1" }))).toMatchObject({ status: "success" });
    expect(mocks.permission).toHaveBeenCalledWith("properties", "update");
    expect(mocks.rpc).toHaveBeenCalledWith("edit_listing_record_versioned", expect.objectContaining({ p_record_type: "property", p_values: { expectedUpdatedAt: version, name: "Huset", address: "Gatan 1", city: "Staden", photoUrl: null, designation: null, yearBuilt: 1980, publiclyListed: true } }));
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("edits address metadata in the same versioned operation while allowing explicit clearing", async () => {
    expect(await updatePropertyAction(idle, form({
      id: "property", expectedUpdatedAt: version, name: "Huset", address: "Gatan 1", city: "Staden", photoUrl: "", designation: "", yearBuilt: "1980",
      postalCode: " 592 30 ", municipality: " Vadstena ", energyClass: " C ", emergencyPhone: " ", publiclyListed: "1",
    }))).toMatchObject({ status: "success" });
    expect(mocks.rpc).toHaveBeenCalledWith("edit_listing_record_versioned", expect.objectContaining({
      p_record_type: "property", p_values: expect.objectContaining({ expectedUpdatedAt: version, postalCode: "592 30", municipality: "Vadstena", energyClass: "C", emergencyPhone: null, publiclyListed: true }),
    }));
  });
  it("can hide a property with an unchanged legacy construction year without rewriting the year", async () => {
    const lookup = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn() };
    lookup.maybeSingle.mockResolvedValue({ data: { yearBuilt: 2096 }, error: null });
    mocks.from.mockReturnValue(lookup);
    const values = { id: "property", expectedUpdatedAt: version, name: "Huset", address: "Gatan 1", city: "Staden", photoUrl: "", designation: "", yearBuilt: "2096" };

    expect(await updatePropertyAction(idle, form(values))).toMatchObject({ status: "success" });
    expect(lookup.eq.mock.calls).toEqual([["organizationId", "org"], ["id", "property"]]);
    expect(mocks.rpc).toHaveBeenCalledWith("edit_listing_record_versioned", expect.objectContaining({
      p_record_type: "property", p_values: { expectedUpdatedAt: version, name: "Huset", address: "Gatan 1", city: "Staden", photoUrl: null, designation: null, publiclyListed: false },
    }));

    mocks.rpc.mockClear();
    for (const rejected of [form({ ...values, publiclyListed: "1" }), form({ ...values, yearBuilt: "2097" })]) {
      expect(await updatePropertyAction(idle, rejected)).toMatchObject({
        status: "error", fieldErrors: { yearBuilt: ["Ange ett giltigt fyrsiffrigt byggnadsår."] },
      });
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("lets the owner hide an unchanged blank legacy name while rejecting a new or republished blank name", async () => {
    const lookup = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn() };
    lookup.maybeSingle.mockResolvedValue({ data: { name: "   ", address: "Gatan 1", city: "Staden", yearBuilt: 1980 }, error: null });
    mocks.from.mockReturnValue(lookup);
    const values = { id: "property", expectedUpdatedAt: version, name: "   ", address: "Gatan 1", city: "Staden", photoUrl: "", designation: "", yearBuilt: "1980" };
    expect(await updatePropertyAction(idle, form(values))).toMatchObject({ status: "success" });
    expect(mocks.rpc).toHaveBeenCalledWith("edit_listing_record_versioned", expect.objectContaining({
      p_values: expect.objectContaining({ expectedUpdatedAt: version, name: "   ", publiclyListed: false }),
    }));

    mocks.rpc.mockClear();
    for (const rejected of [form({ ...values, publiclyListed: "1" }), form({ ...values, name: " " })]) {
      expect(await updatePropertyAction(idle, rejected)).toMatchObject({ status: "error", fieldErrors: { name: ["Namn krävs."] } });
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("does not replace the current property photo if the selected image cannot render", async () => {
    const lookup = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn() };
    lookup.maybeSingle.mockResolvedValue({ data: { id: "property", updatedAt: version }, error: null });
    mocks.from.mockReturnValue(lookup);
    vi.mocked(detectImageMimeType).mockReturnValue("image/png");
    const data = form({ id: "property", expectedUpdatedAt: version, name: "Huset", address: "Gatan 1", city: "Staden", photoUrl: "https://example.invalid/original.png", designation: "", yearBuilt: "1980", publiclyListed: "1" });
    const invalid = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    data.set("photoFile", new File([invalid], "bild.png", { type: "image/png" }));

    expect(await updatePropertyAction(idle, data)).toMatchObject({ status: "error", message: expect.stringContaining("40 megapixlar") });
    expect(mocks.from.mock.calls).toEqual([["Property"]]);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
});

describe("media reorder action boundaries", () => {
  it("sends both ordered snapshots with the authenticated actor and succeeds only on true", async () => {
    mocks.rpc.mockResolvedValue({ data: true, error: null });
    expect(await reorderListingMediaAction(idle, order())).toMatchObject({ status: "success" });
    expect(mocks.target).toHaveBeenCalledWith("org", ["allowed-property"], { unitId: "unit" });
    expect(mocks.rpc).toHaveBeenCalledWith("reorder_listing_media", {
      p_organization_id: "org", p_user_id: "staff", p_unit_id: "unit", p_expected_ids: ["a", "b"], p_media_ids: ["b", "a"],
    });
    expect(mocks.revalidate).toHaveBeenCalledWith("/admin/annonser");
  });
  it("rejects malformed JSON before target lookup", async () => {
    expect(await reorderListingMediaAction(idle, form({ unitId: "unit", expectedIds: "[", mediaIds: "[]" }))).toMatchObject({ status: "error" });
    expect(mocks.target).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it.each([
    [null, ["a"]], [["a"], { id: "a" }], [["a"], ["invalid/id"]],
    [["a"], [12]], [["a"], ["x".repeat(129)]], [["a"], Array(1001).fill("a")],
  ])("rejects malformed or unbounded ID arrays before mutation", async (expected, next) => {
    expect(await reorderListingMediaAction(idle, order(expected, next))).toMatchObject({ status: "error" });
    expect(mocks.target).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("does not mutate when permission checking fails", async () => {
    mocks.operational.mockRejectedValue(new Error("forbidden"));
    expect(await reorderListingMediaAction(idle, order())).toMatchObject({ status: "error" });
    expect(mocks.target).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("preserves login recovery feedback when the owner's session expires", async () => {
    mocks.operational.mockRejectedValue(new mocks.AuthError("Inloggning krävs."));
    expect(await reorderListingMediaAction(idle, order())).toEqual({ status: "error", message: "Inloggning krävs." });
    expect(mocks.target).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("does not mutate an unrelated unit", async () => {
    mocks.target.mockResolvedValue(false);
    expect(await reorderListingMediaAction(idle, order())).toEqual({ status: "error", message: "Objektet hittades inte." });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("preserves rejection of duplicate media IDs from the canonical SQL validator", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "invalid_media_order" } });
    expect(await reorderListingMediaAction(idle, order(["a", "b"], ["a", "a"]))).toMatchObject({ status: "error" });
    expect(mocks.rpc).toHaveBeenCalledWith("reorder_listing_media", expect.objectContaining({ p_media_ids: ["a", "a"] }));
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it.each(["PT409", "40001"])("requires a fresh snapshot after a concurrent reorder, insertion or removal (%s)", async (code) => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code, message: "media_changed" } });
    expect(await reorderListingMediaAction(idle, order())).toMatchObject({ status: "error", message: expect.stringContaining("Ladda om sidan") });
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it.each([false, null, "true"])("never treats a failed or malformed SQL result as a completed reorder (%j)", async (data) => {
    mocks.rpc.mockResolvedValue({ data, error: null });
    expect(await reorderListingMediaAction(idle, order())).toMatchObject({ status: "error" });
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it("returns retry feedback when transport fails", async () => {
    mocks.rpc.mockRejectedValue(new Error("socket closed"));
    expect(await reorderListingMediaAction(idle, order())).toMatchObject({ status: "error", message: expect.stringContaining("Försök igen") });
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
});

describe("media caption mutation scope", () => {
  it("does not update a caption outside the actor's scope", async () => {
    mocks.target.mockResolvedValue(false);
    expect(await updateListingMediaCaptionAction(idle, form({ mediaId: "media", caption: "Ny text", expectedCaptionVersion: "0" }))).toMatchObject({ status: "error" });
    expect(mocks.target).toHaveBeenCalledWith("org", ["allowed-property"], { mediaId: "media" });
    expect(mocks.caption).not.toHaveBeenCalled();
  });
  it("passes the reviewed version and returns the canonical saved caption", async () => {
    mocks.caption.mockResolvedValue({ status: "saved", caption: "Ett ljust rum", captionVersion: 4 });
    expect(await updateListingMediaCaptionAction(idle, form({ mediaId: "media", caption: "  Ett\n ljust rum  ", expectedCaptionVersion: "3" }))).toMatchObject({
      status: "success", data: { caption: "Ett ljust rum", captionVersion: 4 },
    });
    expect(mocks.caption).toHaveBeenCalledWith({ mediaId: "media", expectedVersion: 3, caption: "Ett ljust rum" });
    expect(mocks.revalidate).toHaveBeenCalledWith("/admin/annonser");
  });
  it("returns the persisted caption and version when an older editor conflicts", async () => {
    mocks.caption.mockResolvedValue({ status: "conflict", caption: "En ny text", captionVersion: 4 });
    expect(await updateListingMediaCaptionAction(idle, form({ mediaId: "media", caption: "Äldre flik", expectedCaptionVersion: "3" }))).toMatchObject({
      status: "error", data: { captionConflict: true, caption: "En ny text", captionVersion: 4 },
    });
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it("does not try to write a caption without a valid reviewed version", async () => {
    for (const values of [form({ mediaId: "media", caption: "Text" }), form({ mediaId: "media", caption: "Text", expectedCaptionVersion: "2147483648" })]) {
      expect(await updateListingMediaCaptionAction(idle, values)).toMatchObject({ status: "error" });
    }
    expect(mocks.caption).not.toHaveBeenCalled();
  });
  it("does not acknowledge a save when the repository fails", async () => {
    mocks.caption.mockRejectedValue(new Error("Kunde inte spara."));
    expect(await updateListingMediaCaptionAction(idle, form({ mediaId: "media", caption: "Text", expectedCaptionVersion: "0" }))).toEqual({ status: "error", message: "Kunde inte spara." });
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
});

it("FAD-054: rejected stale property and unit edits never claim success or refresh the UI",async()=>{mocks.rpc.mockResolvedValue({data:null,error:{code:"PT409",message:"stale_edit"}});expect(await updatePropertyAction(idle,form({id:"property",expectedUpdatedAt:version,name:"Huset",address:"Gatan 1",city:"Staden",photoUrl:"",designation:"",yearBuilt:"1980"}))).toMatchObject({status:"error"});expect(await updateUnitAction(idle,form({id:"unit",expectedUpdatedAt:version,address:"Gatan 1",city:"Staden",rent:"8500",price:""}))).toMatchObject({status:"error"});expect(mocks.revalidate).not.toHaveBeenCalled();});
