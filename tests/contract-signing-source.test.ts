import { beforeEach, expect, it, vi } from "vitest";
import { publishSigningSource } from "@/lib/repositories/contract-signing-source";
import { createAdminClient } from "@/lib/supabase/admin";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({}));

const source = { organizationId: "org", contractId: "contract", userId: "user" };
const fixture = "%PDF-1.4\n1 0 obj\n<</Type/Catalog>>\nendobj\n%%EOF\n";

function pdf(content: string) {
  return new File([content], "avtal.pdf", { type: "application/pdf" });
}

beforeEach(() => vi.resetAllMocks());

it.each(["%PDF-1.4\ntruncated", "%PDF-fake\n%%EOF", fixture + "unexpected data"])(
  "rejects invalid signing attachments before storage or database access",
  async invalid => {
    await expect(publishSigningSource({ ...source, files: [pdf(fixture), pdf(invalid)] }))
      .rejects.toThrow("måste vara PDF-filer");
    expect(createAdminClient).not.toHaveBeenCalled();
  },
);

it("passes a PDF with a terminated envelope to the existing publication checks", async () => {
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => ({ data: null, error: null }),
  };
  vi.mocked(createAdminClient).mockReturnValue({ from: () => query } as unknown as ReturnType<typeof createAdminClient>);

  await expect(publishSigningSource({ ...source, files: [pdf(fixture)] })).rejects.toThrow("Avtalet hittades inte.");
  expect(createAdminClient).toHaveBeenCalledOnce();
});
