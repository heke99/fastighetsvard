import { createHash, randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ client: vi.fn(), user: vi.fn(), revalidate: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.client }));
vi.mock("@/lib/supabase/env", () => ({ getSupabaseSecretKey: () => "work-photo-test-secret" }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));

import { finalizeWorkOrderPhotosAction, prepareWorkOrderPhotosAction } from "@/app/entreprenor/photo-actions";
import { workOrderPhotoFileUrl } from "@/lib/repositories/work-order-photos";
import { GET } from "@/app/api/work-orders/[id]/photos/[photoId]/route";

const actor = { id: "contractor", organizationId: "org", supplierId: "supplier", permissions: [], roleSlugs: ["contractor"] };
const tables: Record<string, Record<string, unknown>[]> = {};
const staging = new Map<string, Blob>();
const permanent = new Map<string, Blob>();
const upload = vi.fn(), signedUpload = vi.fn(), signDownload = vi.fn(), rpc = vi.fn();
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWNgYPgPAAEDAQBdlO9aAAAAAElFTkSuQmCC", "base64");

function query(table: string) {
  const predicates: ((row: Record<string, unknown>) => boolean)[] = [];
  const result = (single: boolean) => { const rows = (tables[table] ?? []).filter(row => predicates.every(predicate => predicate(row))); return { data: single ? rows[0] ?? null : rows, error: null }; };
  const builder = {
    upsert: async () => ({ error: null }),
    select: () => builder, order: () => builder, limit: () => builder,
    eq: (key: string, value: unknown) => { predicates.push(row => row[key] === value); return builder; },
    is: (key: string, value: unknown) => { predicates.push(row => row[key] === value); return builder; },
    in: (key: string, values: unknown[]) => { predicates.push(row => values.includes(row[key])); return builder; },
    maybeSingle: async () => result(true),
    then: (resolve: (value: ReturnType<typeof result>) => unknown) => Promise.resolve(result(false)).then(resolve),
  };
  return builder;
}
const metadata = () => ({ id: randomUUID(), name: "före.png", type: "image/png", size: png.length, sha256: createHash("sha256").update(png).digest("hex") });
async function prepare() {
  const file = metadata();
  const result = await prepareWorkOrderPhotosAction({ workOrderId: "order", phase: "BEFORE", files: [file] });
  expect(result.status).toBe("ready");
  if (result.status !== "ready" || !result.uploads[0]) throw new Error("missing grant");
  staging.set(result.uploads[0].path, new Blob([png]));
  return { ...result.uploads[0], file };
}
beforeEach(() => {
  vi.clearAllMocks(); staging.clear(); permanent.clear();
  tables.WorkOrder = [{ id: "order", organizationId: "org", supplierId: "supplier", status: "IN_PROGRESS" }];
  tables.Supplier = [{ id: "supplier", organizationId: "org", isActive: true }]; tables.Document = [];
  mocks.user.mockResolvedValue({ ...actor });
  signedUpload.mockImplementation(async (path: string) => ({ data: { path, token: "synthetic-token" }, error: null }));
  signDownload.mockResolvedValue({ data: { signedUrl: "https://storage.example.invalid/file?token=synthetic" }, error: null });
  upload.mockImplementation(async (path: string, bytes: Uint8Array) => {
    if (permanent.has(path)) return { error: { message: "duplicate" } };
    permanent.set(path, new Blob([bytes as BlobPart])); return { error: null };
  });
  rpc.mockImplementation(async (_name: string, args: Record<string, unknown>) => {
    let existing = tables.Document.find(row => row.sha256 === args.p_sha256 && row.workOrderPhotoPhase === args.p_phase);
    if (!existing) {
      existing = { id: args.p_document_id, organizationId: args.p_organization_id, workOrderId: args.p_work_order_id,
        workOrderPhotoPhase: args.p_phase, sha256: args.p_sha256, mimeType: args.p_mime_type, sizeBytes: args.p_size_bytes,
        storageBucket: "maintenance-files", storageKey: `${args.p_organization_id}/work-orders/${args.p_work_order_id}/${String(args.p_phase).toLowerCase()}/${args.p_sha256}.png`, archivedAt: null };
      tables.Document.push(existing);
    }
    return { data: existing.id, error: null };
  });
  mocks.client.mockReturnValue({ from: query, rpc, storage: { from: (bucket: string) => bucket === "maintenance-staging" ? {
    createSignedUploadUrl: signedUpload,
    download: async (path: string) => ({ data: staging.get(path) ?? null, error: null }),
    remove: async (paths: string[]) => { paths.forEach(path => staging.delete(path)); return { error: null }; },
  } : { upload, download: async (path: string) => ({ data: permanent.get(path) ?? null, error: null }), createSignedUrl: signDownload } } });
});

it("binds preparation to the current active supplier and exact organization/order", async () => {
  for (const change of [{ organizationId: "foreign" }, { supplierId: "foreign" }, { roleSlugs: ["tenant"] }]) {
    mocks.user.mockResolvedValue({ ...actor, ...change });
    expect(await prepareWorkOrderPhotosAction({ workOrderId: "order", phase: "BEFORE", files: [metadata()] })).toMatchObject({ status: "error" });
  }
  mocks.user.mockResolvedValue(actor); tables.Supplier[0].isActive = false;
  expect(await prepareWorkOrderPhotosAction({ workOrderId: "order", phase: "BEFORE", files: [metadata()] })).toMatchObject({ status: "error" });
  expect(signedUpload).not.toHaveBeenCalled();
});

it("rejects invalid types, oversize, duplicate content and excess quota before granting uploads", async () => {
  const file = metadata();
  for (const files of [[{ ...file, type: "image/svg+xml" }], [{ ...file, size: 10 * 1024 * 1024 + 1 }], [file, { ...file, id: randomUUID() }], Array(6).fill(file)]) {
    expect(await prepareWorkOrderPhotosAction({ workOrderId: "order", phase: "BEFORE", files })).toMatchObject({ status: "error" });
  }
  tables.Document = Array.from({ length: 5 }, (_, index) => ({ organizationId: "org", workOrderId: "order", workOrderPhotoPhase: "BEFORE", sha256: `${index}`, archivedAt: null }));
  expect(await prepareWorkOrderPhotosAction({ workOrderId: "order", phase: "BEFORE", files: [file] })).toMatchObject({ status: "error" });
  expect(signedUpload).not.toHaveBeenCalled();
});

it("verifies bytes and commits once; lost-response retries reuse the same canonical document", async () => {
  const prepared = await prepare();
  const input = { workOrderId: "order", claims: [prepared.claim] };
  expect(await finalizeWorkOrderPhotosAction(input)).toMatchObject({ status: "success", savedIds: [prepared.file.id] });
  expect(tables.Document).toHaveLength(1); expect(upload).toHaveBeenCalledTimes(1); expect(staging.size).toBe(0);
  expect(await finalizeWorkOrderPhotosAction(input)).toMatchObject({ status: "success", savedIds: [prepared.file.id] });
  const retry = await prepare();
  expect(await finalizeWorkOrderPhotosAction({ workOrderId: "order", claims: [retry.claim] })).toMatchObject({ status: "success", savedIds: [retry.file.id] });
  expect(tables.Document).toHaveLength(1); expect(upload).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith("register_contractor_work_order_photo", expect.objectContaining({ p_organization_id: "org", p_user_id: "contractor", p_work_order_id: "order", p_phase: "BEFORE" }));
});

it("denies edited claims, changed users, reassigned orders and changed file bytes before registration", async () => {
  const prepared = await prepare();
  expect(await finalizeWorkOrderPhotosAction({ workOrderId: "order", claims: [`${prepared.claim}x`] })).toMatchObject({ status: "error", savedIds: [] });
  mocks.user.mockResolvedValue({ ...actor, id: "another-contractor" });
  expect(await finalizeWorkOrderPhotosAction({ workOrderId: "order", claims: [prepared.claim] })).toMatchObject({ status: "error", savedIds: [] });
  mocks.user.mockResolvedValue(actor); tables.WorkOrder[0].supplierId = "another-supplier";
  expect(await finalizeWorkOrderPhotosAction({ workOrderId: "order", claims: [prepared.claim] })).toMatchObject({ status: "error", savedIds: [] });
  tables.WorkOrder[0].supplierId = "supplier";
  staging.set(prepared.path, new Blob([Buffer.alloc(png.length, "x")]));
  expect(await finalizeWorkOrderPhotosAction({ workOrderId: "order", claims: [prepared.claim] })).toMatchObject({ status: "error", savedIds: [] });
  expect(upload).not.toHaveBeenCalled(); expect(rpc).not.toHaveBeenCalled();
});

it("retains staging bytes on a registration failure and safely recovers an uncertain permanent upload", async () => {
  const prepared = await prepare();
  rpc.mockResolvedValueOnce({ data: null, error: { code: "network" } });
  expect(await finalizeWorkOrderPhotosAction({ workOrderId: "order", claims: [prepared.claim] })).toMatchObject({ status: "error", savedIds: [] });
  expect(staging.has(prepared.path)).toBe(true); expect(permanent.size).toBe(1); expect(tables.Document).toHaveLength(0);
  expect(await finalizeWorkOrderPhotosAction({ workOrderId: "order", claims: [prepared.claim] })).toMatchObject({ status: "success", savedIds: [prepared.file.id] });
  expect(permanent.size).toBe(1); expect(tables.Document).toHaveLength(1);
});

it("allows exact committed replay after approval while blocking new images", async () => {
  const prepared = await prepare();
  await finalizeWorkOrderPhotosAction({ workOrderId: "order", claims: [prepared.claim] });
  const newGrant = await prepare();
  tables.WorkOrder[0].status = "APPROVED";
  signedUpload.mockClear();
  const retry = await prepareWorkOrderPhotosAction({ workOrderId: "order", phase: "BEFORE",
    files: [metadata(), { ...metadata(), sha256: "f".repeat(64) }] });
  expect(retry).toMatchObject({ status: "ready", uploads: [{ replay: true }, null] });
  expect(signedUpload).not.toHaveBeenCalled();
  if (retry.status !== "ready") throw new Error("missing retry");
  expect(await finalizeWorkOrderPhotosAction({ workOrderId: "order", claims: [retry.uploads[0]!.claim] })).toMatchObject({ status: "success" });
  expect(await finalizeWorkOrderPhotosAction({ workOrderId: "order", claims: [prepared.claim] })).toMatchObject({ status: "success" });
  tables.Document = [];
  expect(await finalizeWorkOrderPhotosAction({ workOrderId: "order", claims: [newGrant.claim] })).toMatchObject({ status: "error", savedIds: [] });
});

it("signs only the canonical private file for its current contractor or authorized staff", async () => {
  const prepared = await prepare();
  await finalizeWorkOrderPhotosAction({ workOrderId: "order", claims: [prepared.claim] });
  const params = { params: Promise.resolve({ id: "order", photoId: prepared.file.id }) };
  const preview = await GET(new Request("https://app.example.invalid/file?visning=bild"), params);
  expect(preview.status).toBe(303); expect(preview.headers.get("Cache-Control")).toBe("private, no-store");
  expect(signDownload).toHaveBeenLastCalledWith(expect.stringContaining("org/work-orders/order/before/"), 60, { download: false });
  mocks.user.mockResolvedValue({ ...actor, supplierId: null, permissions: ["workorders:read"], roleSlugs: ["caretaker"] });
  expect(await workOrderPhotoFileUrl("order", prepared.file.id, false)).toContain("storage.example.invalid");
  expect(signDownload).toHaveBeenLastCalledWith(expect.any(String), 60, { download: true });
  tables.Document[0].storageKey = "other-org/work-orders/order/before/file.png";
  expect(await workOrderPhotoFileUrl("order", prepared.file.id, false)).toBeNull();
  mocks.user.mockResolvedValue({ ...actor, roleSlugs: ["tenant"], supplierId: null });
  expect((await GET(new Request("https://app.example.invalid/file"), params)).status).toBe(404);
});
