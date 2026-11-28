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
