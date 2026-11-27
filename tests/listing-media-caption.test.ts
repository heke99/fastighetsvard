import { beforeEach, describe, expect, it, vi } from "vitest";
import { updateListingMediaCaptionAction } from "@/app/admin/listing-media-actions";

const mocks = vi.hoisted(() => ({
  requireOperationalPermission: vi.fn(),
  propertyScopeForPermission: vi.fn(),
  listingTargetInScope: vi.fn(),
  updateUnitMediaCaption: vi.fn(),
  revalidatePath: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/auth", () => ({ requireOperationalPermission: mocks.requireOperationalPermission }));
vi.mock("@/lib/permissions", () => ({ propertyScopeForPermission: mocks.propertyScopeForPermission }));
vi.mock("@/lib/repositories/operational-property", () => ({ listingTargetInScope: mocks.listingTargetInScope }));
vi.mock("@/lib/repositories/media-operations", () => ({ updateUnitMediaCaption: mocks.updateUnitMediaCaption }));

function updateCaption(caption: string) {
  const formData = new FormData();
  formData.set("mediaId", "image-id");
  formData.set("caption", caption);
  return updateListingMediaCaptionAction({ status: "idle" }, formData);
}

describe("listing image and floorplan alternative text", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireOperationalPermission.mockResolvedValue({ organizationId: "owner-org" });
    mocks.propertyScopeForPermission.mockReturnValue(["property-1"]);
    mocks.listingTargetInScope.mockResolvedValue(true);
    mocks.updateUnitMediaCaption.mockResolvedValue(true);
  });

  it("checks the listing update scope and saves normalized text", async () => {
    expect(await updateCaption("  Ljus  hall med träparkett  ")).toMatchObject({ status: "success" });
    expect(mocks.requireOperationalPermission).toHaveBeenCalledWith("listings", "update");
    expect(mocks.listingTargetInScope).toHaveBeenCalledWith("owner-org", ["property-1"], { mediaId: "image-id" });
    expect(mocks.updateUnitMediaCaption).toHaveBeenCalledWith({
      organizationId: "owner-org", mediaId: "image-id", caption: "Ljus hall med träparkett",
    });
  });

  it("stores null to restore the public fallback", async () => {
    expect(await updateCaption("   ")).toMatchObject({ status: "success" });
    expect(mocks.updateUnitMediaCaption).toHaveBeenCalledWith(expect.objectContaining({ caption: null }));
  });

  it("rejects other properties and overly long descriptions", async () => {
    mocks.listingTargetInScope.mockResolvedValue(false);
    expect(await updateCaption("Hall")).toMatchObject({ status: "error" });
    expect(await updateCaption("x".repeat(121))).toMatchObject({ status: "error" });
    expect(mocks.updateUnitMediaCaption).not.toHaveBeenCalled();
  });
});
