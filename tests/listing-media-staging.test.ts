import { beforeEach, describe, expect, it, vi } from "vitest";
import { maintenanceUploadFile,MAX_MAINTENANCE_FILE_BYTES } from "@/lib/maintenance-upload";
import {
  listingUploadRequest,
  prepareListingMediaUploads,
  readStagedListingMedia,
} from "@/lib/repositories/listing-media-staging";

const storage = vi.hoisted(() => ({
  createSignedUploadUrl: vi.fn(),
  list: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ storage: { from: () => storage } }),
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
    storage.list.mockResolvedValue({ data: [], error: null });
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

  it("removes old abandoned staging objects and rejects expired finalization tickets", async () => {
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    try {
      storage.list.mockResolvedValue({
        data: [
          { id: "old", name: "old", created_at: new Date(start - 4 * 60 * 60 * 1000).toISOString() },
          { id: "new", name: "new", created_at: new Date(start - 5 * 60 * 1000).toISOString() },
        ],
        error: null,
      });
      const [{ ticket }] = await prepareListingMediaUploads(scope, [file]);
      expect(storage.remove).toHaveBeenCalledWith(["old"]);
      clock.mockReturnValue(start + 60 * 60 * 1000);
      expect(() => readStagedListingMedia(asForm(ticket), scope)).toThrow();
    } finally {
      clock.mockRestore();
    }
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
