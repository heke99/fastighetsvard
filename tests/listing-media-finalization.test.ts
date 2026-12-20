import sharp from "sharp";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { uploadListingMedia } from "@/lib/repositories/listing-media";

const operations = vi.hoisted(() => ({
  download: vi.fn(),
  clearStage: vi.fn(),
  upload: vi.fn(),
  deletePublic: vi.fn(),
  insert: vi.fn(),
  readMedia: vi.fn(),
  duplicate: vi.fn(),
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
        limit: () => ({ maybeSingle: operations.duplicate }),
        maybeSingle: () => table === "Unit" ? ({ data: { id: "unit-a" }, error: null }) : operations.readMedia(),
        insert: operations.insert,
        upsert: operations.recovery,
      };
      return query;
    },
  }),
}));

let png: Uint8Array<ArrayBuffer>;
const input = {
  organizationId: "org-a",
  unitId: "unit-a",
  media: [{ id: "ticket-a", name: "plan.png", kind: "FLOORPLAN" as const, type: "image/png", size: 0 }],
};

describe("finalizing listing uploads", () => {
  beforeAll(async () => {
    png = new Uint8Array(await sharp({ create: { width: 3, height: 2, channels: 3, background: "blue" } }).png().toBuffer());
    input.media[0].size = png.length;
  });

  beforeEach(() => {
    vi.resetAllMocks();
    operations.clearStage.mockResolvedValue({ error: null });
    operations.upload.mockResolvedValue({ error: null });
    operations.insert.mockResolvedValue({ error: null });
    operations.deletePublic.mockResolvedValue({ error: null });
    operations.readMedia.mockResolvedValue({data:null,error:null});
    operations.duplicate.mockResolvedValue({data:null,error:null});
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
    operations.download.mockResolvedValue({ data: new Blob([new Uint8Array(png.length)], { type: "image/png" }), error: null });
    expect(await uploadListingMedia(input)).toEqual({ uploaded: 0, failed: ["plan.png"], uploadedIds: [], failedIds: ["ticket-a"], invalidImageIds: ["ticket-a"] });
    expect(operations.upload).not.toHaveBeenCalled();
    expect(operations.clearStage).toHaveBeenCalledWith(["ticket-a"]);
  });

  it("rejects a matching PNG signature with an invalid image body before making it permanent", async () => {
    const invalid = png.slice(0, -20);
    operations.download.mockResolvedValue({ data: new Blob([invalid]), error: null });
    const corruptUpload = { ...input, media: [{ ...input.media[0], size: invalid.length }] };
    expect(await uploadListingMedia(corruptUpload)).toMatchObject({ uploaded: 0, invalidImageIds: ["ticket-a"] });
    expect(operations.recovery).not.toHaveBeenCalled();
    expect(operations.upload).not.toHaveBeenCalled();
    expect(operations.insert).not.toHaveBeenCalled();
    expect(operations.clearStage).toHaveBeenCalledWith(["ticket-a"]);
  });

  it("rejects a valid photo that exceeds the public image pixel limit", async () => {
    const large = new Uint8Array(await sharp({ create: { width: 8000, height: 6000, channels: 3, background: "blue" } }).jpeg().toBuffer());
    operations.download.mockResolvedValue({ data: new Blob([large]), error: null });
    const largeUpload = { ...input, media: [{ ...input.media[0], name: "photo.jpg", type: "image/jpeg", size: large.length }] };
    expect(await uploadListingMedia(largeUpload)).toMatchObject({ uploaded: 0, invalidImageIds: ["ticket-a"] });
    expect(operations.recovery).not.toHaveBeenCalled();
    expect(operations.upload).not.toHaveBeenCalled();
    expect(operations.insert).not.toHaveBeenCalled();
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

  it("F61 skips a verified duplicate before permanent storage", async () => {
    operations.download.mockResolvedValue({ data: new Blob([png]), error: null });
    operations.duplicate.mockResolvedValue({ data: { id: "original" }, error: null });
    expect(await uploadListingMedia(input)).toMatchObject({ uploaded: 0, duplicateMediaIds: ["original"] });
    expect(operations.upload).not.toHaveBeenCalled();
    expect(operations.insert).not.toHaveBeenCalled();
  });

  it("F61 lets the atomic adoption report a duplicate and retains cleanup for the new copy", async () => {
    operations.download.mockResolvedValue({ data: new Blob([png]), error: null });
    operations.insert.mockResolvedValue({ data: "prior-photo", error: null });
    expect(await uploadListingMedia(input)).toMatchObject({ uploaded: 0, duplicateMediaIds: ["prior-photo"], failedIds: ["ticket-a"] });
    expect(operations.insert).toHaveBeenCalledWith("append_listing_media", expect.objectContaining({p_sha256: expect.stringMatching(/^[a-f0-9]{64}$/)}));
    expect(operations.deletePublic).not.toHaveBeenCalled();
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
  it("keeps the existing replay receipt for an upload finalized before full image validation", async () => {
    const oldImage = png.subarray(0, 8);
    operations.readMedia.mockResolvedValue({ data: { id: "ticket-a", kind: "FLOORPLAN", storageKey: "org-a/unit-a/floorplan/ticket-a.png" }, error: null });
    operations.download.mockResolvedValue({ data: null, error: { status: 404 } });
    operations.permanentDownload.mockResolvedValue({ data: new Blob([oldImage]), error: null });
    const oldUpload = { ...input, media: [{ ...input.media[0], size: oldImage.length }] };
    expect(await uploadListingMedia(oldUpload)).toMatchObject({ uploaded: 1, uploadedIds: ["ticket-a"] });
    expect(operations.upload).not.toHaveBeenCalled();
    expect(operations.insert).not.toHaveBeenCalled();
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
  it("F76 persists B then A on retry and never overrides a later manual sort", async () => {
    const other = await sharp({create:{width:3,height:2,channels:3,background:"red"}}).png().toBuffer();
    const a = { ...input.media[0], kind: "IMAGE" as const, id: "A" };
    const b = { ...a, id: "B", size: other.length };
    operations.download.mockRejectedValueOnce(new Error("lost A"))
      .mockResolvedValueOnce({data:new Blob([new Uint8Array(other)])})
      .mockResolvedValueOnce({data:new Blob([png])});
    expect(await uploadListingMedia({...input,media:[a,b]})).toMatchObject({uploadedIds:["B"],failedIds:["A"]});
    expect(await uploadListingMedia({...input,media:[a]})).toMatchObject({uploadedIds:["A"],failedIds:[]});
    expect(operations.insert.mock.calls.map(([name,args])=>[name,args.p_media_id])).toEqual([
      ["append_listing_media","B"],["append_listing_media","A"],
    ]);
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
