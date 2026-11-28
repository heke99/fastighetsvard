import { beforeEach, describe, expect, it, vi } from "vitest";
import { uploadListingMedia } from "@/lib/repositories/listing-media";

const operations = vi.hoisted(() => ({
  download: vi.fn(),
  clearStage: vi.fn(),
  upload: vi.fn(),
  deletePublic: vi.fn(),
  insert: vi.fn(),
  readMedia: vi.fn(),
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
      },
    },
    rpc: operations.insert,
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        order: () => query,
        limit: () => ({ maybeSingle: () => ({ data: null, error: null }) }),
        maybeSingle: () => table === "Unit" ? ({ data: { id: "unit-a" }, error: null }) : operations.readMedia(),
        insert: operations.insert,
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
    operations.readMedia.mockResolvedValue({ data: { id: "ticket-a" }, error: null });
    expect(await uploadListingMedia(input)).toEqual({ uploaded: 1, failed: [], uploadedIds: ["ticket-a"], failedIds: [] });
    expect(operations.upload).not.toHaveBeenCalled();
    expect(operations.insert).not.toHaveBeenCalled();
    expect(operations.clearStage).toHaveBeenCalledWith(["ticket-a"]);
  });
  it("continues after one transport failure and returns exact partial file IDs", async () => {
    operations.download.mockRejectedValueOnce(new Error("connection interrupted"))
      .mockResolvedValueOnce({ data: new Blob([png]), error: null });
    const result = await uploadListingMedia({ ...input, media: [...input.media, { ...input.media[0], id: "ticket-b" }] });
    expect(result).toEqual({ uploaded: 1, failed: ["plan.png"], uploadedIds: ["ticket-b"], failedIds: ["ticket-a"] });
    expect(operations.insert).toHaveBeenCalledTimes(1);
  });
  it("does not discard a committed acknowledgement when only staging cleanup loses its response", async () => {
    operations.download.mockResolvedValue({ data: new Blob([png]), error: null });
    operations.clearStage.mockRejectedValueOnce(new Error("cleanup response lost"));
    expect(await uploadListingMedia(input)).toEqual({ uploaded: 1, failed: [], uploadedIds: ["ticket-a"], failedIds: [] });
  });
});
