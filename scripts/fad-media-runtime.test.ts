import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { createClient } from "@supabase/supabase-js";
import { afterEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ loseResponse: false, rollback: false, rejectStageCleanup: false }));
vi.mock("@/lib/supabase/admin", async importOriginal => {
  const original = await importOriginal<typeof import("@/lib/supabase/admin")>();
  return { createAdminClient: () => {
    const client = original.createAdminClient();
    return {
      from: client.from.bind(client),
      storage: {
        from(bucket: string) {
          const files = client.storage.from(bucket);
          const remove = files.remove.bind(files);
          files.remove = async paths => {
            if (bucket === "listing-media-staging" && state.rejectStageCleanup) {
              state.rejectStageCleanup = false;
              return { data: null, error: Object.assign(new Error("Fixture Storage unavailable"), { status: 503 }) } as Awaited<ReturnType<typeof remove>>;
            }
            return remove(paths);
          };
          return files;
        },
      },
      rpc: async (name: string, parameters: Record<string, unknown>) => {
        const response = await client.rpc(name as never, (state.rollback && name === "append_listing_media"
          ? { ...parameters, p_unit_id: "missing-fixture-unit" } : parameters) as never);
        if (state.loseResponse && name === "append_listing_media" && !response.error) {
          state.loseResponse = false;
          return { data: null, error: { code: "fetch_error" } };
        }
        return response;
      },
    };
  } };
});
import { uploadListingMedia } from "@/lib/repositories/listing-media";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const local = url && new URL(url).hostname === "127.0.0.1";
const { FAD_MEDIA_ORG, FAD_MEDIA_UNIT, SUPABASE_SECRET_KEY } = process.env;
const acceptance = it.runIf(Boolean(local && FAD_MEDIA_ORG && FAD_MEDIA_UNIT && SUPABASE_SECRET_KEY));
const staged: string[] = [];
afterEach(async () => {
  state.loseResponse = false; state.rollback = false; state.rejectStageCleanup = false;
  if (staged.length && url && SUPABASE_SECRET_KEY) {
    const client = createClient(url, SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
    expect((await client.storage.from("listing-media-staging").remove(staged.splice(0))).error).toBeNull();
  }
});

// Distinct storage fault cases share one unit. Only the deduplication case should repeat bytes.
async function fixture(background: string) {
  const admin = createClient(url!, SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  const id = randomUUID(); staged.push(id);
  const bytes = await sharp({ create: { width: 80, height: 60, channels: 3, background } }).png().toBuffer();
  expect((await admin.storage.from("listing-media-staging").upload(id, bytes, { contentType: "image/png" })).error).toBeNull();
  const key = `${FAD_MEDIA_ORG}/${FAD_MEDIA_UNIT}/image/${id}.png`;
  return { admin, id, bytes, key, input: { organizationId: FAD_MEDIA_ORG!, unitId: FAD_MEDIA_UNIT!, media: [{ id, name: "fixture.png", kind: "IMAGE" as const, type: "image/png", size: bytes.length }] } };
}

acceptance("reconciles an actual commit after its response is lost and never acknowledges missing target bytes", async () => {
  const { admin, id, bytes, key, input } = await fixture("blue");
  state.loseResponse = true;
  expect(await uploadListingMedia(input)).toMatchObject({ uploaded: 1, uploadedIds: [id] });
  const row = await admin.from("UnitMedia").select("id,storageKey").eq("id", id).single();
  expect(row.error).toBeNull(); expect(row.data?.storageKey).toBe(key);
  const file = await admin.storage.from("listing-media").download(key);
  expect(file.error).toBeNull(); expect(Buffer.from(await file.data!.arrayBuffer()).equals(bytes)).toBe(true);
  expect(await uploadListingMedia(input)).toMatchObject({ uploaded: 1, uploadedIds: [id] });
  expect((await admin.storage.from("listing-media").remove([key])).error).toBeNull();
  expect(await uploadListingMedia(input)).toMatchObject({ uploaded: 0, failedIds: [id] });
  expect((await admin.from("UnitMedia").select("id").eq("id", id).single()).error).toBeNull();
});

acceptance("preserves retry bytes and a permanent object after an actual rolled-back SQL operation", async () => {
  const { admin, id, bytes, key, input } = await fixture("orange");
  state.rollback = true;
  expect(await uploadListingMedia(input)).toMatchObject({ uploaded: 0, failedIds: [id] });
  expect((await admin.from("UnitMedia").select("id").eq("id", id).maybeSingle()).data).toBeNull();
  const failedFile = await admin.storage.from("listing-media").download(key);
  expect(failedFile.error).toBeNull(); expect(Buffer.from(await failedFile.data!.arrayBuffer()).equals(bytes)).toBe(true);
  expect((await admin.storage.from("listing-media-staging").download(id)).error).toBeNull();
  state.rollback = false;
  expect(await uploadListingMedia(input)).toMatchObject({ uploaded: 1, uploadedIds: [id] });
  expect((await admin.from("UnitMedia").select("id").eq("id", id)).data).toHaveLength(1);
});


acceptance("returns the committed receipt during a staging remove error and cleans the same file on retry", async () => {
  const { admin, id, key, input } = await fixture("green");
  state.rejectStageCleanup = true;
  const receipt = await uploadListingMedia(input);
  expect(receipt).toMatchObject({ uploaded: 1, uploadedIds: [id] });
  expect((await admin.storage.from("listing-media-staging").download(id)).error).toBeNull();

  expect(await uploadListingMedia(input)).toEqual(receipt);
  expect((await admin.storage.from("listing-media-staging").download(id)).error).toBeTruthy();
  expect((await admin.from("UnitMedia").select("id,storageKey").eq("id", id)).data).toEqual([{ id, storageKey: key }]);
  expect((await admin.storage.from("listing-media").download(key)).error).toBeNull();
});

acceptance("rejects identical bytes under a new ticket without creating another permanent file", async () => {
  const first = await fixture("purple");
  const second = await fixture("purple");
  expect(second.bytes.equals(first.bytes)).toBe(true);
  expect(await uploadListingMedia(first.input)).toMatchObject({ uploaded: 1, uploadedIds: [first.id] });
  expect(await uploadListingMedia(second.input)).toMatchObject({
    uploaded: 0, uploadedIds: [], failedIds: [second.id], duplicateMediaIds: [first.id],
  });
  const rows = await first.admin.from("UnitMedia").select("id").in("id", [first.id, second.id]);
  expect(rows.error).toBeNull();
  expect(rows.data).toEqual([{ id: first.id }]);
  const files = first.admin.storage.from("listing-media");
  const retained = await files.download(first.key);
  expect(retained.error).toBeNull();
  expect(Buffer.from(await retained.data!.arrayBuffer()).equals(first.bytes)).toBe(true);
  const copies = await files.list(first.key.slice(0, first.key.lastIndexOf("/")), { search: second.id });
  expect(copies.error).toBeNull();
  expect(copies.data).toEqual([]);
});
