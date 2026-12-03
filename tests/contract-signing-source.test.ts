import { beforeEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { getCurrentSigningSource, getMySigningEvidence, publishSigningSource } from "@/lib/repositories/contract-signing-source";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createSigningPdfFixture } from "../scripts/fixtures/signing-pdf.mjs";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: vi.fn() }));

const source = { organizationId: "org", contractId: "contract", userId: "user" };
const fixture = createSigningPdfFixture();

function pdf(content: string | Uint8Array, name = "avtal.pdf", type = "application/pdf") {
  return new File([typeof content === "string" ? content : new Uint8Array(content)], name, { type });
}

beforeEach(() => vi.resetAllMocks());

it("retries a transient gateway failure once and returns the verified signing source", async () => {
  const data = { versionId: "v1", canSign: true };
  const rpc = vi.fn()
    .mockResolvedValueOnce({ status: 502, data: null, error: { code: "" } })
    .mockResolvedValueOnce({ status: 200, data, error: null });
  vi.mocked(createServerSupabaseClient).mockResolvedValue({ rpc } as unknown as Awaited<ReturnType<typeof createServerSupabaseClient>>);

  await expect(getCurrentSigningSource("contract")).resolves.toEqual(data);
  expect(rpc.mock.calls).toEqual([
    ["current_contract_signing_source", { p_contract_id: "contract" }],
    ["current_contract_signing_source", { p_contract_id: "contract" }],
  ]);
});

it.each([{ status: 502, code: "", attempts: 2 }, { status: 403, code: "42501", attempts: 1 }])(
  "keeps a failed signing-source read visible with exactly $attempts attempts ($status)", async ({ status, code, attempts }) => {
    const rpc = vi.fn().mockResolvedValue({ status, data: null, error: { code, message: "Internal detail" } });
    vi.mocked(createServerSupabaseClient).mockResolvedValue({ rpc } as unknown as Awaited<ReturnType<typeof createServerSupabaseClient>>);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await expect(getCurrentSigningSource("contract")).rejects.toThrow("Avtalsversionen kunde inte hämtas.");
      expect(rpc).toHaveBeenCalledTimes(attempts);
      expect(log).toHaveBeenCalledExactlyOnceWith("FaddeBo contract signing source read failed", { status, code });
    } finally {
      log.mockRestore();
    }
  },
);

it("requires a current authorized version before querying evidence", async () => {
  const rpc = vi.fn().mockResolvedValue({ status: 200, data: null, error: null });
  const from = vi.fn();
  vi.mocked(createServerSupabaseClient).mockResolvedValue({ rpc, from } as unknown as Awaited<ReturnType<typeof createServerSupabaseClient>>);

  await expect(getMySigningEvidence("org", "contract", "v1")).resolves.toBeNull();
  expect(rpc).toHaveBeenCalledOnce();
  expect(from).not.toHaveBeenCalled();
});

it.each(["%PDF-1.4\ntruncated", "%PDF-fake\n%%EOF", fixture.toString() + "unexpected data",
  "%PDF-1.4\n1 0 obj\n<</Type/Catalog>>\nendobj\n%%EOF\n",
  createSigningPdfFixture("empty", { empty: true }), createSigningPdfFixture("blank", { blank: true }),
  createSigningPdfFixture("script", { script: true })])(
  "rejects invalid signing attachments before storage or database access",
  async invalid => {
    await expect(publishSigningSource({ ...source, files: [pdf(fixture), pdf(invalid, "bilaga.pdf")] }))
      .rejects.toThrow("bilaga.pdf: filen måste vara en läsbar PDF");
    expect(createAdminClient).not.toHaveBeenCalled();
  },
);

it("accepts a structurally readable one-page PDF before the existing publication checks", async () => {
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => ({ data: null, error: null }),
  };
  vi.mocked(createAdminClient).mockReturnValue({ from: () => query } as unknown as ReturnType<typeof createAdminClient>);

  await expect(publishSigningSource({ ...source, files: [pdf(fixture)] })).rejects.toThrow("Avtalet hittades inte.");
  expect(createAdminClient).toHaveBeenCalledOnce();
});

it("rejects the wrong MIME before accessing a previous contract version", async () => {
  await expect(publishSigningSource({ ...source, files: [pdf(fixture, "fel.pdf", "text/plain")] }))
    .rejects.toThrow("fel.pdf: filen måste vara en läsbar PDF");
  expect(createAdminClient).not.toHaveBeenCalled();
});

it("rejects an actual encrypted PDF without attempting to publish a new version", async () => {
  const encrypted = readFileSync("tests/fixtures/signing-encrypted.pdf");
  await expect(publishSigningSource({ ...source, files: [pdf(encrypted, "krypterad.pdf")] }))
    .rejects.toThrow("krypterad.pdf: filen måste vara en läsbar PDF");
  expect(createAdminClient).not.toHaveBeenCalled();
});

it("rejects the package byte limit before parser, database or storage work", async () => {
  await expect(publishSigningSource({ ...source, files: [pdf(new Uint8Array(4 * 1024 * 1024 + 1))] }))
    .rejects.toThrow("totalt högst 4 MB");
  expect(createAdminClient).not.toHaveBeenCalled();
});
