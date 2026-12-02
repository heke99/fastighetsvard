import { beforeEach, describe, expect, it, vi } from "vitest";
import { uploadListingMedia } from "@/lib/repositories/listing-media";

const operations = vi.hoisted(() => ({
  download: vi.fn(),
  clearStage: vi.fn(),
  upload: vi.fn(),
  deletePublic: vi.fn(),
  insert: vi.fn(),
  readMedia: vi.fn(),
  permanentDownload: vi.fn(),
  recovery: vi.fn(),
  protect: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    storage: {
      from: (bucket: string) => bucket === "listing-media-staging" ? {
        download: operations.download,
        remove: operations.clearStage,
      } : {
        upload: operations.upload,
        remove: operations.deletePublic,
        download: operations.permanentDownload,
      },
    },
    rpc: (name:string, parameters:unknown) => name === "protect_listing_stage" ? operations.protect(name, parameters) : name==="register_listing_media_recovery" ? operations.recovery(name,parameters) : operations.insert(name,parameters),
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        order: () => query,
        limit: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
        maybeSingle: () => table === "Unit" ? ({ data: { id: "unit-a" }, error: null }) : operations.readMedia(),
        insert: operations.insert,
        upsert: operations.recovery,
      };
      return query;
    },
  }),
}));

const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const input = {
  organizationId: "org-a",
  unitId: "unit-a",
  media: [{ id: "ticket-a", name: "plan.png", kind: "FLOORPLAN" as const, type: "image/png", size: png.length }],
};

describe("finalizing listing uploads", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    operations.clearStage.mockResolvedValue({ error: null });
    operations.upload.mockResolvedValue({ error: null });
    operations.insert.mockResolvedValue({ error: null });
    operations.deletePublic.mockResolvedValue({ error: null });
    operations.readMedia.mockResolvedValue({data:null,error:null});
    operations.recovery.mockResolvedValue({ error: null });
    operations.protect.mockResolvedValue({ data: true, error: null });
    operations.permanentDownload.mockResolvedValue({ data: new Blob([png]), error: null });
  });

  it("does not read or finalize a stage a worker has already claimed", async () => {
    operations.protect.mockResolvedValueOnce({ data: false, error: null });
    expect(await uploadListingMedia(input)).toMatchObject({ uploaded: 0, failedIds: ["ticket-a"] });
    expect(operations.download).not.toHaveBeenCalled();
    expect(operations.insert).not.toHaveBeenCalled();
  });

  it("checks staged bytes independently of the advertised type", async () => {
    operations.download.mockResolvedValue({ data: new Blob(["notimage"], { type: "image/png" }), error: null });
    expect(await uploadListingMedia(input)).toEqual({ uploaded: 0, failed: ["plan.png"], uploadedIds: [], failedIds: ["ticket-a"] });
    expect(operations.upload).not.toHaveBeenCalled();
    expect(operations.clearStage).toHaveBeenCalledWith(["ticket-a"]);
  });

  it("publishes checked media and persists its stable identifier", async () => {
    operations.download.mockResolvedValue({ data: new Blob([png]), error: null });
    expect(await uploadListingMedia(input)).toEqual({ uploaded: 1, failed: [], uploadedIds: ["ticket-a"], failedIds: [] });
    expect(operations.upload).toHaveBeenCalledWith(
      expect.stringMatching(/^org-a\/unit-a\/floorplan\/.+\.png$/),
      expect.any(Buffer),
      { contentType: "image/png", upsert: false },
    );
    expect(operations.insert).toHaveBeenCalledWith("append_listing_media", expect.objectContaining({
      p_media_id: "ticket-a", p_unit_id: "unit-a", p_kind: "FLOORPLAN",
    }));
    expect(operations.clearStage).toHaveBeenCalledWith(["ticket-a"]);
  });

  it("preserves a permanent object when commit outcome is unverified", async () => {
    operations.download.mockResolvedValue({ data: new Blob([png]), error: null });
    operations.insert.mockResolvedValue({ error: { code: "23503" } });
    expect(await uploadListingMedia(input)).toEqual({ uploaded: 0, failed: ["plan.png"], uploadedIds: [], failedIds: ["ticket-a"] });
    expect(operations.deletePublic).not.toHaveBeenCalled();
    expect(operations.clearStage).not.toHaveBeenCalled();
  });
  it("recognizes the committed row after a lost response", async () => {
    operations.download.mockResolvedValue({data:new Blob([png]),error:null});
    operations.insert.mockResolvedValue({error:{code:"fetch_error"}});
    operations.readMedia.mockResolvedValueOnce({data:null,error:null}).mockResolvedValueOnce({data:{id:"ticket-a",storageKey:"org-a/unit-a/floorplan/ticket-a.png"},error:null});
    expect(await uploadListingMedia(input)).toEqual({uploaded:1,failed:[],uploadedIds:["ticket-a"],failedIds:[]});
    expect(operations.deletePublic).not.toHaveBeenCalled();
    expect(operations.clearStage).toHaveBeenCalledWith(["ticket-a"]);
  });
  it("replays an existing stable media ID without uploading or appending again", async () => {
    operations.readMedia.mockResolvedValue({ data: { id: "ticket-a", kind: "FLOORPLAN", storageKey: "org-a/unit-a/floorplan/ticket-a.png" }, error: null });
    operations.download.mockResolvedValue({ data: null, error: { status: 404 } });
    expect(await uploadListingMedia(input)).toEqual({ uploaded: 1, failed: [], uploadedIds: ["ticket-a"], failedIds: [] });
    expect(operations.upload).not.toHaveBeenCalled();
    expect(operations.insert).not.toHaveBeenCalled();
    expect(operations.clearStage).toHaveBeenCalledWith(["ticket-a"]);
    expect(operations.permanentDownload).toHaveBeenCalledWith("org-a/unit-a/floorplan/ticket-a.png");
  });
  it.each([null, new Blob(["badbytes"])])("never acknowledges a row whose permanent file is missing or changed", async data => {
    operations.readMedia.mockResolvedValue({ data: { id: "ticket-a", kind: "FLOORPLAN", storageKey: "org-a/unit-a/floorplan/ticket-a.png" }, error: null });
    operations.permanentDownload.mockResolvedValue({ data, error: data ? null : { status: 404 } });
    expect(await uploadListingMedia(input)).toMatchObject({ uploaded: 0, failedIds: ["ticket-a"] });
    expect(operations.clearStage).not.toHaveBeenCalled();
    expect(operations.deletePublic).not.toHaveBeenCalled();
  });
  it("retains a differing retry stage and preserves the original permanent file", async () => {
    operations.readMedia.mockResolvedValue({ data: { id: "ticket-a", kind: "FLOORPLAN", storageKey: "org-a/unit-a/floorplan/ticket-a.png" }, error: null });
    operations.download.mockResolvedValue({ data: new Blob(["different"]), error: null });
    expect(await uploadListingMedia(input)).toMatchObject({ uploaded: 0, failedIds: ["ticket-a"] });
    expect(operations.clearStage).not.toHaveBeenCalled();
    expect(operations.upload).not.toHaveBeenCalled();
  });
  it("registers cleanup before permanent upload and keeps it on a rolled-back commit", async () => {
    operations.download.mockResolvedValue({ data: new Blob([png]), error: null });
    operations.insert.mockResolvedValue({ error: { code: "23503" } });
    expect(await uploadListingMedia(input)).toMatchObject({ uploaded: 0 });
    expect(operations.recovery).toHaveBeenCalledWith("register_listing_media_recovery", expect.objectContaining({ p_storage_key: "org-a/unit-a/floorplan/ticket-a.png",p_organization_id:"org-a",p_unit_id:"unit-a" }));
    expect(operations.recovery.mock.invocationCallOrder[0]).toBeLessThan(operations.upload.mock.invocationCallOrder[0]);
    expect(operations.deletePublic).not.toHaveBeenCalled();
  });
  it("creates no permanent file when durable recovery registration fails", async () => {
    operations.download.mockResolvedValue({ data: new Blob([png]), error: null });
    operations.recovery.mockResolvedValue({ error: { code: "57014" } });
    expect(await uploadListingMedia(input)).toMatchObject({ uploaded: 0 });
    expect(operations.upload).not.toHaveBeenCalled();
  });
  it("continues after one transport failure and returns exact partial file IDs", async () => {
    operations.download.mockRejectedValueOnce(new Error("connection interrupted"))
      .mockResolvedValueOnce({ data: new Blob([png]), error: null });
    const result = await uploadListingMedia({ ...input, media: [...input.media, { ...input.media[0], id: "ticket-b" }] });
    expect(result).toEqual({ uploaded: 1, failed: ["plan.png"], uploadedIds: ["ticket-b"], failedIds: ["ticket-a"] });
    expect(operations.insert).toHaveBeenCalledTimes(1);
  });
  it("returns the saved receipt and retries staging cleanup after a returned Storage error", async () => {
    operations.download.mockResolvedValue({ data: new Blob([png]), error: null });
    operations.clearStage.mockResolvedValueOnce({ error: { status: 503 } });
    const receipt = { uploaded: 1, failed: [], uploadedIds: ["ticket-a"], failedIds: [] };

    expect(await uploadListingMedia(input)).toEqual(receipt);
    operations.readMedia.mockResolvedValue({
      data: { id: "ticket-a", kind: "FLOORPLAN", storageKey: "org-a/unit-a/floorplan/ticket-a.png" },
      error: null,
    });

    expect(await uploadListingMedia(input)).toEqual(receipt);
    expect(operations.clearStage).toHaveBeenCalledTimes(2);
    expect(operations.clearStage).toHaveBeenLastCalledWith(["ticket-a"]);
    expect(operations.upload).toHaveBeenCalledTimes(1);
    expect(operations.insert).toHaveBeenCalledTimes(1);
  });

  it("does not discard a committed acknowledgement when only staging cleanup loses its response", async () => {
    operations.download.mockResolvedValue({ data: new Blob([png]), error: null });
    operations.clearStage.mockRejectedValueOnce(new Error("cleanup response lost"));
    expect(await uploadListingMedia(input)).toEqual({ uploaded: 1, failed: [], uploadedIds: ["ticket-a"], failedIds: [] });
  });
});
