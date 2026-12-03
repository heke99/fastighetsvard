import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  submitApplicationAction,
  submitCommercialApplicationAction,
} from "@/app/(public)/annons/[slug]/ansok/actions";

const { session, submit } = vi.hoisted(() => ({ session: vi.fn(), submit: vi.fn() }));

vi.mock("@/lib/auth", () => ({
  getCurrentUserSession: session,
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

beforeEach(() => {
  session.mockReset().mockResolvedValue({
    status: "authenticated",
    user: { organizationId: "test-org", personId: "test-person" },
  });
  submit.mockReset().mockResolvedValue({ applicationId: "saved-app" });
});

it.each([
  ["rental", submitApplicationAction],
  ["commercial", submitCommercialApplicationAction],
] as const)("%s application distinguishes an unavailable session from an expired one", async (_category, action) => {
  session.mockResolvedValueOnce({ status: "unavailable" }).mockResolvedValueOnce({ status: "unauthenticated" });
  const form = validForm();

  expect(await action({ status: "idle" }, form)).toMatchObject({
    status: "error",
    message: expect.stringContaining("Uppgifterna finns kvar här"),
  });
  expect(await action({ status: "idle" }, form)).toMatchObject({
    status: "error",
    message: expect.stringContaining("Logga in"),
  });
  expect(submit).not.toHaveBeenCalled();
});

describe("rental application form submission", () => {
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

  it("accepts the database maximum monthly income", async () => {
    const form = validForm();
    form.set("monthlyIncome", "100000000");
    await expect(submitApplicationAction({ status: "idle" }, form)).rejects.toThrow("skickad=saved-app");
    expect(submit).toHaveBeenCalledWith("test-org", expect.objectContaining({ monthlyIncome: 100_000_000 }));
  });

  it("rejects income one öre over the database maximum before submission", async () => {
    const form = validForm();
    form.set("monthlyIncome", "100000000,01");
    expect(await submitApplicationAction({ status: "idle" }, form)).toMatchObject({
      status: "error",
      fieldErrors: { monthlyIncome: expect.any(String) },
    });
    expect(submit).not.toHaveBeenCalled();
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
