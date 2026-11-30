import { beforeEach, describe, expect, it, vi } from "vitest";
import { submitApplicationAction } from "@/app/(public)/annons/[slug]/ansok/actions";

const { submit } = vi.hoisted(() => ({ submit: vi.fn() }));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: async () => ({ organizationId: "test-org", personId: "test-person" }),
}));

vi.mock("@/lib/services/applications", () => ({ submitApplication: submit }));

vi.mock("next/navigation", () => ({
  redirect(path: string) {
    throw new Error(path);
  },
}));

function validForm() {
  const form = new FormData();
  form.set("listingId", "test-listing");
  form.set("slug", "test-listing");
  form.set("idempotencyKey", "9ef48576-6481-4151-a8a8-056b7070d317");
  form.set("employment", "anstalld");
  form.set("monthlyIncome", "25000");
  form.set("consent", "1");
  return form;
}

describe("rental application form submission", () => {
  beforeEach(() => { submit.mockReset(); submit.mockResolvedValue({applicationId:"saved-app"}); });

  it.each([
    [undefined, false],
    ["1", true],
  ])("passes the internal-transfer choice %s as %s", async (checkbox, expected) => {
    const form = validForm();
    if (checkbox) form.set("isInternalTransfer", checkbox);
    await expect(submitApplicationAction({ status: "idle" }, form)).rejects.toThrow(
      "/mina-sidor/ansokningar?skickad=saved-app"
    );
    expect(submit).toHaveBeenCalledWith("test-org", expect.objectContaining({ isInternalTransfer: expected }));
  });
});

it.each([["employment","unknown"],["desiredMoveInDate","2026-02-31"],["message","x".repeat(4001)],["monthlyIncome","1000000000"],["currentHousing","unknown"]])("FAD-238: rejects invalid %s before any write",async(field,value)=>{
 submit.mockReset();const form=validForm();form.set(field,value);
 expect(await submitApplicationAction({status:"idle"},form)).toMatchObject({status:"error",fieldErrors:{[field]:expect.any(String)}});
 expect(submit).not.toHaveBeenCalled();
});
it("FAD-238: irrelevant conditional fields are not submitted",async()=>{
 submit.mockReset();submit.mockResolvedValue({applicationId:"saved-app"});
 const form=validForm();form.set("employment","student");form.set("employer","old employer");form.set("employmentType","visstid");form.set("currentHousing","villa");form.set("currentLandlord","old landlord");
 await expect(submitApplicationAction({status:"idle"},form)).rejects.toThrow("skickad=saved-app");
 expect(submit).toHaveBeenCalledWith("test-org",expect.objectContaining({employer:undefined,employmentType:undefined,currentLandlord:undefined}));
});

it.each([null, {}, {applicationId: 7}, {applicationId: " "}, {applicationId: "../other"}])("FAD-236: a malformed saved identity never redirects to a success receipt: %j", async receipt => {
  submit.mockReset(); submit.mockResolvedValue(receipt);
  expect(await submitApplicationAction({status:"idle"}, validForm())).toMatchObject({status:"error",message:expect.stringContaining("kvittens")});
});
