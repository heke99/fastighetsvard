import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMaintenanceAction } from "@/app/(portal)/mina-sidor/felanmalan/ny/actions";

const { create, upload } = vi.hoisted(() => ({
  create: vi.fn(),
  upload: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: async () => ({ id: "test-user", organizationId: "test-org", personId: "test-person" }),
}));

vi.mock("@/lib/services/maintenance", () => ({ createMaintenanceRequest: create }));
vi.mock("@/lib/repositories/portal-records", () => ({ listMyRentalUnits: async () => [{ id: "my-unit", propertyId: "my-property" }] }));
vi.mock("@/lib/repositories/maintenance-files", () => ({
  finalizeMaintenanceUploads: upload,
}));

vi.mock("next/navigation", () => ({
  redirect(path: string) {
    throw new Error(path);
  },
}));

function validForm() {
  const form = new FormData();
  form.set("operationId", "ccb72825-62f4-4659-b84a-9a921ff2f73a");
  form.set("locationId", "property:my-property");
  form.set("category", "VVS");
  form.set("title", "Vattenläcka");
  form.set("description", "Det droppar från ett rör.");
  return form;
}

describe("maintenance request receipt", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    create.mockResolvedValue({ id: "saved-request", requestNumber: 83 });
  });

  it("opens the saved request without query-string claims", async () => {
    await expect(createMaintenanceAction({ status: "idle" }, validForm()))
      .resolves.toMatchObject({ status: "saved", requestId: "saved-request" });
    expect(create).toHaveBeenCalledWith("test-org", expect.objectContaining({
      operationId: "ccb72825-62f4-4659-b84a-9a921ff2f73a",
      propertyId: "my-property",
      unitId: undefined,
    }), "test-user");
  });

  it("rejects a property outside the person's rentals", async () => {
    const form = validForm();
    form.set("locationId", "property:other-property");
    await expect(createMaintenanceAction({ status: "idle" }, form)).resolves.toMatchObject({
      status: "error",
      fieldErrors: { locationId: expect.any(String) },
    });
    expect(create).not.toHaveBeenCalled();
  });

  it("returns a saved receipt with a server-derived attachment warning", async () => {
    const form = validForm();
    form.append("attachmentClaim", "test-claim");
    upload.mockResolvedValue({ uploaded: 0, failed: 1 });
    const result = await createMaintenanceAction({ status: "idle" }, form);
    expect(result).toEqual({
      status: "saved",
      requestId: "saved-request",
      message: "Felanmälan #83 är registrerad. Bilagorna kunde inte laddas upp.",
      retryAttachmentSlots: [0],
    });
  });
  it("returns only unfinished original slots after both staging and finalization failures", async () => {
    const form = validForm();
    form.append("attachmentClaim", "slot-0");
    form.append("attachmentClaim", "slot-2");
    form.set("failedUploads", "1");
    upload.mockResolvedValue({ uploaded: 1, failed: 1, uploadedSlots: [0] });
    expect(await createMaintenanceAction({ status: "idle" }, form)).toMatchObject({ status: "saved", requestId: "saved-request", retryAttachmentSlots: [1, 2] });
    expect(create).toHaveBeenCalledTimes(1);
  });
});

it("FAD-134: missing canonical receipt is an error and does not attach files",async()=>{vi.resetAllMocks();create.mockResolvedValueOnce({requestNumber:83});const form=validForm();form.append("attachmentClaim","fixture");expect(await createMaintenanceAction({status:"idle"},form)).toMatchObject({status:"error",message:expect.stringContaining("kvittens")});expect(upload).not.toHaveBeenCalled();});
