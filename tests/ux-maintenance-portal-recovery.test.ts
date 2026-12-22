import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ client: vi.fn(), user: vi.fn(), revalidate: vi.fn(), reply: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.client }));
vi.mock("@/lib/supabase/env", () => ({ getSupabaseSecretKey: () => "unit-test-signing-secret" }));
vi.mock("@/lib/repositories/listing-media", () => ({ detectImageMimeType: () => null }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/repositories/maintenance-comments", () => ({ addSharedMaintenanceReply: mocks.reply }));

import { finalizeMaintenanceUploads, prepareMaintenanceUploads } from "@/lib/repositories/maintenance-files";
import { finalizeExistingMaintenanceUploadAction, prepareExistingMaintenanceUploadAction } from "@/app/(portal)/mina-sidor/felanmalan/[id]/attachment-actions";
import { replyToMyMaintenanceAction } from "@/app/(portal)/mina-sidor/felanmalan/[id]/actions";

const actor = { id: "user", personId: "person", organizationId: "org", person: { firstName: "Test", lastName: "Person" } };
const operationId = "12345678-1234-4234-8234-123456789abc";
const context = { requestId: "request", operationId };
const scope = { organizationId: "org", personId: "person", ...context };
const target = { id: "request", organizationId: "org", personId: "person", propertyId: "property", unitId: "unit" };
const requests = new Map<string, Record<string, unknown>>();
const documents = new Map<string, Record<string, unknown>>();
const staging = new Map<string, Blob>();
const permanent = new Map<string, Uint8Array>();
const queries: { table: string; filters: [string, unknown][] }[] = [];
const upload = vi.fn();
const download = vi.fn();
const signedUpload = vi.fn();
const removePermanent = vi.fn();
const reserve = vi.fn(async (_input: { storageKey: string }) => ({ error: null }));
let raceWinner: Record<string, unknown> | null = null;

function database(table: string) {
  if (table === "MaintenanceUploadRecovery") return { upsert: reserve };
  const filters: [string, unknown][] = [];
  queries.push({ table, filters });
  let insert: Record<string, unknown> | undefined;
  const execute = (single: boolean) => {
    if (insert) {
      const id = String(insert.id);
      if (raceWinner) { documents.set(id, { ...insert, ...raceWinner }); raceWinner = null; }
      if (documents.has(id)) return { data: null, error: null };
      documents.set(id, insert);
      return { data: { id }, error: null };
    }
    const rows = [...(table === "MaintenanceRequest" ? requests : documents).values()]
      .filter(row => filters.every(([key, value]) => row[key] === value));
    return { data: single ? rows[0] ?? null : rows, error: null };
  };
  const builder = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn((key: string, value: unknown) => { filters.push([key, value]); return builder; }),
    upsert: vi.fn((value: Record<string, unknown>) => { insert = value; return builder; }),
    maybeSingle: vi.fn(async () => execute(true)),
    then: (resolve: (value: ReturnType<typeof execute>) => unknown) => Promise.resolve(execute(false)).then(resolve),
  };
  return builder;
}
function file(content = "%PDF-attachment", name = "bild.pdf") {
  const bytes = Buffer.from(content);
  return { name, type: "application/pdf" as const, size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}
async function prepare(content = "%PDF-attachment", slot?: number) {
  const prepared = await prepareExistingMaintenanceUploadAction({ ...context, files: [{ ...file(content), slot }] });
  expect(prepared.status).toBe("ready");
  if (prepared.status !== "ready" || !prepared.uploads[0]) throw new Error("Expected upload grant");
  staging.set(prepared.uploads[0].path, new Blob([content]));
  return prepared.uploads[0];
}
function finalization(claims: string[]) {
  return { ...scope, propertyId: "property", unitId: "unit", uploadedByUserId: "user", requireRequestBinding: true, claims };
}
function replyForm(operation = operationId) {
  const data = new FormData();
  data.set("requestId", "request"); data.set("operationId", operation); data.set("body", "  Hej förvaltaren  ");
  return data;
}

beforeEach(() => {
  vi.resetAllMocks();
  requests.clear(); documents.clear(); staging.clear(); permanent.clear(); queries.length = 0; raceWinner = null;
  requests.set("request", { ...target });
  mocks.user.mockResolvedValue(actor);
  signedUpload.mockImplementation(async (path: string) => ({ data: { path, token: "signed-upload-token" }, error: null }));
  download.mockImplementation(async (path: string) => ({ data: staging.get(path) ?? null, error: staging.has(path) ? null : { message: "missing" } }));
  upload.mockImplementation(async (path: string, bytes: Uint8Array) => { permanent.set(path, bytes); return { error: null }; });
  removePermanent.mockImplementation(async (paths: string[]) => { paths.forEach(path => permanent.delete(path)); return { error: null }; });
  mocks.client.mockReturnValue({
    from: database,
    storage: { from: (bucket: string) => bucket === "maintenance-staging"
      ? { createSignedUploadUrl: signedUpload, download, remove: async (paths: string[]) => { paths.forEach(path => staging.delete(path)); return { error: null }; } }
      : { upload, remove: removePermanent } },
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("authorized attachment recovery", () => {
  it("checks exact organization and person before exposing upload grants", async () => {
    await prepare();
    expect(queries[0]).toEqual({ table: "MaintenanceRequest", filters: [["organizationId", "org"], ["personId", "person"], ["id", "request"]] });
    expect(queries[1].filters).toEqual([["organizationId", "org"], ["personId", "person"], ["maintenanceRequestId", "request"]]);
  });
  it.each([{ organizationId: "other" }, { personId: "other" }])("denies a request owned by another actor (%j)", async (changes) => {
    mocks.user.mockResolvedValue({ ...actor, ...changes });
    expect(await prepareExistingMaintenanceUploadAction({ ...context, files: [file()] })).toMatchObject({ status: "error", message: "Felanmälan hittades inte." });
    expect(await finalizeExistingMaintenanceUploadAction({ ...context, claims: ["claim"] })).toMatchObject({ status: "error", uploadedSlots: [] });
    expect(signedUpload).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
  });
  it("requires a current person session for both phases", async () => {
    mocks.user.mockResolvedValue(null);
    expect(await prepareExistingMaintenanceUploadAction({ ...context, files: [file()] })).toMatchObject({ status: "error" });
    expect(await finalizeExistingMaintenanceUploadAction({ ...context, claims: ["claim"] })).toMatchObject({ status: "error" });
    expect(mocks.client).not.toHaveBeenCalled();
  });
  it("rejects unbounded files, invalid hashes and duplicate content before signing", async () => {
    for (const files of [Array(6).fill(file()), [{ ...file(), sha256: "bad" }], [file(), file()]]) {
      expect(await prepareExistingMaintenanceUploadAction({ ...context, files })).toMatchObject({ status: "error" });
    }
    expect(signedUpload).not.toHaveBeenCalled();
  });
  it("reserves no new document and creates no case during preparation", async () => {
    await prepare();
    expect(documents.size).toBe(0);
    expect(requests.size).toBe(1);
    expect(upload).not.toHaveBeenCalled();
  });
  it("retains a failed original slot and skips slots already durably occupied", async () => {
    documents.set("request-attachment-0", { id: "request-attachment-0", organizationId: "org", personId: "person", maintenanceRequestId: "request", sha256: "existing" });
    const grant = await prepare("%PDF-remaining", 4);
    expect(grant.slot).toBe(4);
    expect(await finalizeExistingMaintenanceUploadAction({ ...context, claims: [grant.claim] })).toMatchObject({ status: "success", uploadedSlots: [4] });
    expect(documents.has("request-attachment-0")).toBe(true);
    expect(documents.has("request-attachment-4")).toBe(true);
  });
  it("rejects a sixth file while preserving all five durable slots", async () => {
    for (let slot = 0; slot < 5; slot += 1) documents.set(`request-attachment-${slot}`, { id: `request-attachment-${slot}`, organizationId: "org", personId: "person", maintenanceRequestId: "request", sha256: `old-${slot}` });
    expect(await prepareExistingMaintenanceUploadAction({ ...context, files: [file()] })).toMatchObject({ status: "error", message: expect.stringContaining("fem bilagor") });
    expect(signedUpload).not.toHaveBeenCalled();
    expect(documents.size).toBe(5);
  });
  it("retries a failed storage write with the same claim without duplicating a document", async () => {
    const grant = await prepare();
    upload.mockResolvedValueOnce({ error: { message: "connection lost" } });
    expect(await finalizeExistingMaintenanceUploadAction({ ...context, claims: [grant.claim] })).toMatchObject({ status: "error", uploadedSlots: [] });
    expect(documents.size).toBe(0);
    expect(staging.has(grant.path)).toBe(true);
    expect(await finalizeExistingMaintenanceUploadAction({ ...context, claims: [grant.claim] })).toMatchObject({ status: "success", uploadedSlots: [0] });
    expect(documents.size).toBe(1);
    expect(staging.has(grant.path)).toBe(false);
    expect(mocks.revalidate).toHaveBeenCalledWith("/mina-sidor/felanmalan/request");
  });
  it("replays a completed finalization after a lost response without another upload", async () => {
    const grant = await prepare();
    await finalizeMaintenanceUploads(finalization([grant.claim]));
    expect(await finalizeMaintenanceUploads(finalization([grant.claim]))).toEqual({ uploaded: 1, failed: 0, uploadedSlots: [0] });
    expect(upload).toHaveBeenCalledTimes(1);
    expect(documents.size).toBe(1);
  });
  it("recognizes an already saved file after reselecting it with a new operation", async () => {
    const first = await prepare();
    await finalizeMaintenanceUploads(finalization([first.claim]));
    const prepared = await prepareExistingMaintenanceUploadAction({ requestId: "request", operationId: "22345678-1234-4234-8234-123456789abc", files: [file()] });
    expect(prepared.status).toBe("ready");
    if (prepared.status !== "ready" || !prepared.uploads[0]) throw new Error("Expected grant");
    expect(prepared.slots).toEqual([0]);
    expect(await finalizeExistingMaintenanceUploadAction({ requestId: "request", operationId: "22345678-1234-4234-8234-123456789abc", claims: [prepared.uploads[0].claim] })).toMatchObject({ status: "success", uploadedSlots: [0] });
    expect(upload).toHaveBeenCalledTimes(1);
    expect(documents.size).toBe(1);
  });
  it("reports a competing different file, then retries into an available slot", async () => {
    const first = await prepare("%PDF-first");
    const second = await prepare("%PDF-second");
    await finalizeMaintenanceUploads(finalization([first.claim]));
    expect(await finalizeMaintenanceUploads(finalization([second.claim]))).toEqual({ uploaded: 0, failed: 1, uploadedSlots: [] });
    expect(documents.size).toBe(1);
    expect(documents.get("request-attachment-0")?.sha256).toBe(file("%PDF-first").sha256);
    const retried = await prepare("%PDF-second", 0);
    expect(retried.slot).toBe(1);
    expect(await finalizeMaintenanceUploads(finalization([retried.claim]))).toMatchObject({ uploaded: 1, failed: 0, uploadedSlots: [1] });
    expect(documents.size).toBe(2);
  });
  it("does not acknowledge a different concurrent upsert winner and defers cleanup of the losing file", async () => {
    const grant = await prepare();
    raceWinner = { sha256: "another-content-hash", storageKey: "other-key" };
    expect(await finalizeMaintenanceUploads(finalization([grant.claim]))).toEqual({ uploaded: 0, failed: 1, uploadedSlots: [] });
    expect(removePermanent).not.toHaveBeenCalled();
    expect(reserve).toHaveBeenCalledWith(expect.objectContaining({storageKey: [...permanent.keys()][0]}), expect.anything());
    expect(documents.get("request-attachment-0")?.storageKey).toBe("other-key");
    expect(permanent.size).toBe(1);
  });
  it("returns only confirmed slots after a partial batch failure", async () => {
    const prepared = await prepareExistingMaintenanceUploadAction({ ...context, files: [file("%PDF-first"), file("%PDF-second")] });
    if (prepared.status !== "ready" || prepared.uploads.some(grant => !grant)) throw new Error("Expected grants");
    const [first, second] = prepared.uploads;
    staging.set(first!.path, new Blob(["%PDF-first"]));
    staging.set(second!.path, new Blob(["%PDF-second"]));
    upload.mockResolvedValueOnce({ error: { message: "failed first" } });
    expect(await finalizeExistingMaintenanceUploadAction({ ...context, claims: [first!.claim, second!.claim] })).toMatchObject({ status: "error", uploadedSlots: [1] });
    expect(documents.has("request-attachment-0")).toBe(false);
    expect(documents.has("request-attachment-1")).toBe(true);
  });
  it("rejects an altered or expired claim before writing a file", async () => {
    const grant = await prepare();
    expect(await finalizeMaintenanceUploads(finalization([grant.claim + "x"]))).toMatchObject({ uploaded: 0, failed: 1 });
    const later = Date.now() + 3 * 3_600_000;
    vi.spyOn(Date, "now").mockReturnValue(later);
    expect(await finalizeMaintenanceUploads(finalization([grant.claim]))).toMatchObject({ uploaded: 0, failed: 1 });
    expect(upload).not.toHaveBeenCalled();
  });
  it("rejects a claim bound to another request even when the same person owns both", async () => {
    const grant = await prepare();
    requests.set("other", { ...target, id: "other" });
    expect(await finalizeMaintenanceUploads({ ...finalization([grant.claim]), requestId: "other" })).toMatchObject({ uploaded: 0, failed: 1 });
    expect(upload).not.toHaveBeenCalled();
  });
  it("does not allow unbound original-create claims through existing-request finalization", async () => {
    const [grant] = await prepareMaintenanceUploads({ organizationId: "org", personId: "person", operationId }, [file()]);
    expect(await finalizeMaintenanceUploads(finalization([grant!.claim]))).toMatchObject({ uploaded: 0, failed: 1 });
    expect(upload).not.toHaveBeenCalled();
  });
  it("checks the actual bytes against the signed content hash", async () => {
    const grant = await prepare("%PDF-correct");
    staging.set(grant.path, new Blob(["%PDF-changed"]));
    expect(await finalizeMaintenanceUploads(finalization([grant.claim]))).toMatchObject({ uploaded: 0, failed: 1 });
    expect(upload).not.toHaveBeenCalled();
  });
  it("reports a preparation transport failure without mutating the request", async () => {
    signedUpload.mockRejectedValueOnce(new Error("offline"));
    expect(await prepareExistingMaintenanceUploadAction({ ...context, files: [file()] })).toMatchObject({ status: "error", message: expect.stringContaining("filurval finns kvar") });
    expect(documents.size).toBe(0);
    expect(requests.size).toBe(1);
  });
});

describe("resident reply retry identity", () => {
  it("K100 rejects disabled requests on the server and acknowledges a deliberately requested follow-up", async () => {
    const data = replyForm();
    data.set("followUp", "1");
    try {
      vi.stubEnv("MAINTENANCE_FOLLOW_UP_ENABLED", "false");
      expect(await replyToMyMaintenanceAction({ status: "idle" }, data)).toMatchObject({ status: "error" });
      expect(mocks.reply).not.toHaveBeenCalled();
      vi.stubEnv("MAINTENANCE_FOLLOW_UP_ENABLED", "true");
      expect(await replyToMyMaintenanceAction({ status: "idle" }, data)).toMatchObject({ status: "success", message: expect.stringContaining("återöppning") });
      expect(mocks.reply).toHaveBeenCalledWith(expect.objectContaining({ requestFollowUp: true, operationId }));
    } finally { vi.unstubAllEnvs(); }
  });
  it("binds the message and operation to the authenticated person", async () => {
    expect(await replyToMyMaintenanceAction({ status: "idle" }, replyForm())).toMatchObject({ status: "success", nextOperationId: expect.any(String) });
    expect(mocks.reply).toHaveBeenCalledWith({ organizationId: "org", personId: "person", actorUserId: "user", requestId: "request", authorName: "Test Person", body: "Hej förvaltaren", operationId });
  });
  it("preserves the current operation across denial and retries", async () => {
    mocks.reply.mockRejectedValueOnce(new Error("Felanmälan hittades inte."));
    const prior = { status: "success" as const, nextOperationId: operationId };
    expect(await replyToMyMaintenanceAction(prior, replyForm())).toMatchObject({ status: "error", nextOperationId: operationId });
    await replyToMyMaintenanceAction({ status: "error", nextOperationId: operationId }, replyForm());
    expect(mocks.reply.mock.calls.map(([input]) => input.operationId)).toEqual([operationId, operationId]);
  });
  it("does not send a message after session expiry", async () => {
    mocks.user.mockResolvedValue(null);
    expect(await replyToMyMaintenanceAction({ status: "idle" }, replyForm())).toMatchObject({ status: "error", message: "Logga in för att svara." });
    expect(mocks.reply).not.toHaveBeenCalled();
  });
});
