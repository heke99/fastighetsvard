import { beforeEach, describe, expect, it, vi } from "vitest";
import { maintenanceUploadFile,MAX_MAINTENANCE_FILE_BYTES } from "@/lib/maintenance-upload";
import {
  cleanupListingMediaStaging,
  listingUploadRequest,
  prepareListingMediaUploads,
  readStagedListingMedia,
} from "@/lib/repositories/listing-media-staging";

const storage = vi.hoisted(() => ({
  createSignedUploadUrl: vi.fn(),
  rpc: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ rpc: storage.rpc, storage: { from: () => storage } }),
}));
vi.mock("@/lib/supabase/env", () => ({ getSupabaseSecretKey: () => "testing-key" }));

const scope = { organizationId: "org-a", userId: "owner-a", unitId: "unit-a", listingId: "listing-a" };
const file = { name: "plan.png", type: "image/png", size: 15 * 1024 * 1024, kind: "FLOORPLAN" } as const;

function asForm(...tickets: string[]) {
  const form = new FormData();
  for (const ticket of tickets) form.append("listingMediaTicket", ticket);
  return form;
}

describe("direct listing media staging", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    storage.rpc.mockResolvedValue({ data: true, error: null });
    storage.remove.mockResolvedValue({ error: null });
    storage.createSignedUploadUrl.mockResolvedValue({ data: { token: "storage-token" }, error: null });
  });

  it("accepts 15 MiB and checks file counts and MIME types", () => {
    expect(listingUploadRequest.safeParse({ ...scope, files: [file] }).success).toBe(true);
    expect(listingUploadRequest.safeParse({ ...scope, files: [{ ...file, size: file.size + 1 }] }).success).toBe(false);
    expect(listingUploadRequest.safeParse({ ...scope, files: [{ ...file, type: "image/svg+xml" }] }).success).toBe(false);
    expect(listingUploadRequest.safeParse({ ...scope, files: Array(13).fill(file) }).success).toBe(false);
  });

  it("binds validated file metadata and prevents cross-scope use", async () => {
    const [{ path, ticket }] = await prepareListingMediaUploads(scope, [file]);
    expect(storage.createSignedUploadUrl).toHaveBeenCalledWith(path, { upsert: false });
    expect(readStagedListingMedia(asForm(ticket), scope)).toMatchObject([{ ...file, id: path }]);
    for (const other of [
      { organizationId: "org-b" }, { userId: "owner-b" }, { unitId: "unit-b" }, { listingId: undefined },
    ]) {
      expect(() => readStagedListingMedia(asForm(ticket), { ...scope, ...other })).toThrow();
    }
    expect(() => readStagedListingMedia(asForm(ticket, ticket), scope)).toThrow();
    expect(() => readStagedListingMedia(asForm(`${ticket}x`), scope)).toThrow();
  });

  it("protects the stage before signing and rejects expired finalization tickets", async () => {
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    try {
      const [{ path, ticket }] = await prepareListingMediaUploads(scope, [file]);
      expect(storage.rpc).toHaveBeenCalledWith("protect_listing_stage", { p_id: path });
      expect(storage.rpc.mock.invocationCallOrder[0]).toBeLessThan(storage.createSignedUploadUrl.mock.invocationCallOrder[0]);
      expect(storage.remove).not.toHaveBeenCalled();
      clock.mockReturnValue(start + 60 * 60 * 1000);
      expect(() => readStagedListingMedia(asForm(ticket), scope)).toThrow();
    } finally {
      clock.mockRestore();
    }
  });

  it("refuses to issue a fresh signed token once cleanup owns the same key", async () => {
    const [first] = await prepareListingMediaUploads(scope, [file]);
    storage.rpc.mockResolvedValueOnce({ data: false, error: null });
    await expect(prepareListingMediaUploads(scope, [{ ...file, resumeTicket: first.ticket }]))
      .rejects.toThrow("börjat städas bort");
    expect(storage.createSignedUploadUrl).toHaveBeenCalledTimes(1);
  });

  it("retries scheduled cleanup when Storage returns an error before acknowledging claims", async () => {
    const claims = { data: [{ id: "due", claimToken: "lease-a" }], error: null };
    storage.rpc.mockResolvedValueOnce(claims);
    storage.remove.mockResolvedValueOnce({ error: { status: 503 } });
    await expect(cleanupListingMediaStaging()).rejects.toThrow("ta bort tillfälliga filer");
    expect(storage.rpc).toHaveBeenCalledExactlyOnceWith("claim_listing_stage_cleanup", { p_limit: 25 });

    storage.rpc.mockResolvedValueOnce({ data: [{ id: "due", claimToken: "lease-b" }], error: null });
    await expect(cleanupListingMediaStaging()).resolves.toEqual({ checked: 1, removed: 1 });
    expect(storage.remove).toHaveBeenLastCalledWith(["due"]);
    expect(storage.rpc).toHaveBeenLastCalledWith("finish_listing_stage_cleanup", { p_id: "due", p_token: "lease-b" });
  });

  it("renews an expired upload with the same media ID after reauthorization", async () => {
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    try {
      const [first] = await prepareListingMediaUploads(scope, [file]);
      clock.mockReturnValue(start + 2 * 60 * 60 * 1000);
      const [retried] = await prepareListingMediaUploads(scope, [{ ...file, resumeTicket: first.ticket }]);
      expect(retried.path).toBe(first.path);
      expect(retried.upsert).toBe(true);
      expect(storage.createSignedUploadUrl).toHaveBeenLastCalledWith(first.path, { upsert: true });
      expect(readStagedListingMedia(asForm(retried.ticket), scope)).toMatchObject([{ id: first.path }]);
    } finally { clock.mockRestore(); }
  });
  it("does not renew another actor's or unit's ticket", async () => {
    const [first] = await prepareListingMediaUploads(scope, [file]);
    for (const other of [{ userId: "other" }, { organizationId: "other" }, { unitId: "other" }, { listingId: "other" }]) {
      await expect(prepareListingMediaUploads({ ...scope, ...other }, [{ ...file, resumeTicket: first.ticket }])).rejects.toThrow();
    }
    expect(storage.createSignedUploadUrl).toHaveBeenCalledTimes(1);
  });
  it("does not reuse a media ID for changed file metadata", async () => {
    const [first] = await prepareListingMediaUploads(scope, [file]);
    await expect(prepareListingMediaUploads(scope, [{ ...file, size: 50, resumeTicket: first.ticket }])).rejects.toThrow("Filurvalet har ändrats");
    expect(storage.createSignedUploadUrl).toHaveBeenCalledTimes(1);
  });
});

it("FAD-002: maintenance metadata accepts the exact ten MiB limit and rejects larger files",()=>{const f={name:"photo.png",type:"image/png",size:MAX_MAINTENANCE_FILE_BYTES};expect(maintenanceUploadFile.safeParse(f).success).toBe(true);expect(maintenanceUploadFile.safeParse({...f,size:f.size+1}).success).toBe(false);expect(maintenanceUploadFile.safeParse({...f,type:"image/svg+xml"}).success).toBe(false);});
