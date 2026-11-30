import { createHash } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { createSigningPdfFixture } from "../scripts/fixtures/signing-pdf.mjs";
import { finalizeSigningSource, type SigningAsset } from "@/lib/repositories/contract-signing-source";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: vi.fn() }));

const org = "org";
const contract = "contract";
const version = "version";
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
beforeEach(() => vi.resetAllMocks());

function fixture(fileCount = 2) {
  const assets: SigningAsset[] = [];
  const sources = new Map<string, Blob>();
  const archive = new Map<string, Blob>();
  for (let index = 0; index < fileCount; index++) {
    const bytes = createSigningPdfFixture(`Document ${index}`);
    const key = `${org}/${contract}/00000000-0000-0000-0000-${String(index).padStart(12, "0")}.pdf`;
    assets.push({ name: index ? `bilaga-${index}.pdf` : "avtal.pdf", key, sha256: hash(bytes) });
    sources.set(key, new Blob([new Uint8Array(bytes)], { type: "application/pdf" }));
  }
  const upload = vi.fn(async (key: string, bytes: Buffer, _options: { contentType: string; upsert: boolean }) => {
    if (archive.has(key)) return { error: { statusCode: "409" } };
    archive.set(key, new Blob([new Uint8Array(bytes)], { type: "application/pdf" }));
    return { error: null };
  });
  const archiveRead = vi.fn((key: string) => ({ asStream: async () => ({ data: archive.get(key)?.stream() ?? null }) }));
  const sourceRead = vi.fn((key: string) => ({ asStream: async () => ({ data: sources.get(key)?.stream() ?? null }) }));
  const prepare = vi.fn().mockResolvedValue({ error: null });
  const finalize = vi.fn().mockResolvedValue({ error: null });
  const admin = {
    from: (table: string) => {
      const query = {
        select: () => query, eq: () => query, order: () => query, limit: () => query,
        maybeSingle: async () => ({ data: table === "Contract"
          ? { id: contract, status: "SIGNED", landlordCountersignedAt: null }
          : { id: version, documentHash: "a".repeat(64), sourceAssets: assets }, error: null }),
      };
      return query;
    },
    storage: { from: (bucket: string) => bucket === "contract-drafts"
      ? { download: sourceRead }
      : { upload, download: archiveRead } },
    rpc: prepare,
  };
  vi.mocked(createAdminClient).mockReturnValue(admin as unknown as ReturnType<typeof createAdminClient>);
  vi.mocked(createServerSupabaseClient).mockResolvedValue({ rpc: finalize } as unknown as Awaited<ReturnType<typeof createServerSupabaseClient>>);
  return { sources, archive, assets, upload, sourceRead, archiveRead, prepare, finalize };
}

it.each([1, 2, 3, 4, 5])("archives and attests every byte-verified file in a %i-file package", async count => {
  const f = fixture(count);
  await finalizeSigningSource(org, contract, version);
  expect(f.archive.size).toBe(count);
  expect(f.archiveRead).toHaveBeenCalledTimes(count);
  expect(f.prepare).toHaveBeenCalledWith("prepare_contract_signing_package", {
    p_organization_id: org, p_contract_id: contract, p_version_id: version, p_document_hash: "a".repeat(64),
    p_assets: f.assets.map((asset, index) => ({ name: asset.name, sha256: asset.sha256,
      key: `${org}/${contract}/${version}${index ? `-${index}` : ""}.pdf`, sizeBytes: f.sources.get(asset.key)!.size })),
  });
  expect(f.finalize).toHaveBeenCalledWith("finalize_contract_signing_source", { p_contract_id: contract, p_version_id: version });
  expect(f.prepare.mock.invocationCallOrder[0]).toBeLessThan(f.finalize.mock.invocationCallOrder[0]);
  for (const call of f.upload.mock.calls) expect(call[2]).toEqual({ contentType: "application/pdf", upsert: false });
});

it.each([0, 1])("blocks a missing source at index %i before archive or countersign writes", async index => {
  const f = fixture();
  f.sources.delete(f.assets[index].key);
  await expect(finalizeSigningSource(org, contract, version)).rejects.toThrow("saknas eller stämmer inte");
  expect(f.upload).not.toHaveBeenCalled();
  expect(f.prepare).not.toHaveBeenCalled();
  expect(f.finalize).not.toHaveBeenCalled();
});

it("blocks a wrong attachment hash without changing existing signatures", async () => {
  const f = fixture();
  f.sources.set(f.assets[1].key, new Blob([createSigningPdfFixture("changed")], { type: "application/pdf" }));
  await expect(finalizeSigningSource(org, contract, version)).rejects.toThrow("saknas eller stämmer inte");
  expect(f.upload).not.toHaveBeenCalled();
  expect(f.finalize).not.toHaveBeenCalled();
});

it("cancels oversized source streams as soon as the shared package byte budget is exhausted", async () => {
  const f = fixture();
  const cancel = vi.fn();
  let chunks = 0;
  const oversized = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) { chunks++; controller.enqueue(new Uint8Array(64 * 1024)); },
    cancel,
  }, { highWaterMark: 0 });
  f.sourceRead.mockImplementation(key => ({ asStream: async () => ({
    data: key === f.assets[1].key ? oversized : f.sources.get(key)!.stream(),
  }) }));
  await expect(finalizeSigningSource(org, contract, version)).rejects.toThrow("saknas eller stämmer inte");
  expect(cancel).toHaveBeenCalledOnce();
  expect(chunks).toBe(64);
  expect(f.upload).not.toHaveBeenCalled();
  expect(f.finalize).not.toHaveBeenCalled();
});

it("rejects a correctly hashed but unreadable attachment before creating a partial archive", async () => {
  const f = fixture();
  const invalid = Buffer.from("%PDF-1.7\ntruncated\n%%EOF\n");
  f.assets[1].sha256 = hash(invalid);
  f.sources.set(f.assets[1].key, new Blob([invalid], { type: "application/pdf" }));
  await expect(finalizeSigningSource(org, contract, version)).rejects.toThrow("bilaga-1.pdf: filen måste vara en läsbar PDF");
  expect(f.upload).not.toHaveBeenCalled();
  expect(f.finalize).not.toHaveBeenCalled();
});

it("reuses immutable copies after a lost reply and verifies them again on retry", async () => {
  const f = fixture();
  f.finalize.mockResolvedValueOnce({ error: { code: "network" } });
  await expect(finalizeSigningSource(org, contract, version)).rejects.toThrow("Kontrasigneringen kunde inte registreras");
  const firstBytes = await Promise.all([...f.archive.values()].map(blob => blob.text()));
  await finalizeSigningSource(org, contract, version);
  expect(f.archive.size).toBe(2);
  expect(await Promise.all([...f.archive.values()].map(blob => blob.text()))).toEqual(firstBytes);
  expect(f.archiveRead).toHaveBeenCalledTimes(4);
});

it("blocks incomplete/corrupt archives and failed attestation before the final RPC", async () => {
  const f = fixture();
  f.archive.set(`${org}/${contract}/${version}-1.pdf`, new Blob(["corrupt"], { type: "application/pdf" }));
  await expect(finalizeSigningSource(org, contract, version)).rejects.toThrow("bilaga-1.pdf: slutfilen kunde inte verifieras");
  expect(f.prepare).not.toHaveBeenCalled();
  expect(f.finalize).not.toHaveBeenCalled();
  f.archive.clear();
  f.prepare.mockResolvedValueOnce({ error: { code: "55000" } });
  await expect(finalizeSigningSource(org, contract, version)).rejects.toThrow("Dokumentpaketet kunde inte låsas");
  expect(f.finalize).not.toHaveBeenCalled();
});

it("rejects a stale version before reading any files", async () => {
  const f = fixture();
  await expect(finalizeSigningSource(org, contract, "previous-version")).rejects.toThrow("Avtalsversionen har ändrats");
  expect(f.upload).not.toHaveBeenCalled();
  expect(f.finalize).not.toHaveBeenCalled();
});

it("FAD-248: rejects duplicate source identities before reading or writing package bytes", async () => {
  const f = fixture();
  f.assets[1] = { ...f.assets[0], name: "duplicate.pdf" };
  await expect(finalizeSigningSource(org, contract, version)).rejects.toThrow("Avtalsversionen har ändrats");
  expect(f.sourceRead).not.toHaveBeenCalled();
  expect(f.upload).not.toHaveBeenCalled();
  expect(f.prepare).not.toHaveBeenCalled();
  expect(f.finalize).not.toHaveBeenCalled();
});

it("FAD-247: rejects an embedded file even when the PDF is readable and the hash matches", async () => {
  const f = fixture();
  const bytes = createSigningPdfFixture("with attachment", { embedded: true });
  f.assets[1].sha256 = hash(bytes);
  f.sources.set(f.assets[1].key, new Blob([new Uint8Array(bytes)], { type: "application/pdf" }));
  await expect(finalizeSigningSource(org, contract, version)).rejects.toThrow("bilaga-1.pdf: filen måste vara en läsbar PDF");
  expect(f.upload).not.toHaveBeenCalled();
  expect(f.finalize).not.toHaveBeenCalled();
});

it.each([false, true])("FAD-247: rejects file-attachment annotations outside the catalog, hidden=%s", async hiddenAttachment => {
  const f = fixture();
  const bytes = createSigningPdfFixture("with annotation attachment", { fileAttachment: true, hiddenAttachment });
  expect(bytes.toString()).not.toContain("/EmbeddedFiles");
  f.assets[1].sha256 = hash(bytes);
  f.sources.set(f.assets[1].key, new Blob([new Uint8Array(bytes)], { type: "application/pdf" }));
  await expect(finalizeSigningSource(org, contract, version)).rejects.toThrow("bilaga-1.pdf: filen måste vara en läsbar PDF");
  expect(f.upload).not.toHaveBeenCalled();
  expect(f.prepare).not.toHaveBeenCalled();
  expect(f.finalize).not.toHaveBeenCalled();
});
