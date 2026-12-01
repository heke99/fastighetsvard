import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

import { LISTING_MEDIA_MAX_BYTES, LISTING_STAGE_BUCKET, type ListingMediaKind } from "@/lib/listing-upload";

const BUCKET = "listing-media";

interface ListingMediaUpload {
  id: string;
  kind: ListingMediaKind;
  name: string;
  type: string;
  size: number;
}

const EXTENSION_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

/**
 * Ändelsen härleds ur den verifierade bildtypen, aldrig ur filnamnet. Ett
 * uppladdat `bild.php.jpg` får därmed alltid en säker nyckel i Storage.
 */
function extensionFor(mimeType: string): string {
  return EXTENSION_BY_MIME[mimeType] ?? "bin";
}

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  return signature.every((byte, index) => bytes[offset + index] === byte);
}

/**
 * Bestämmer bildtypen ur filens innehåll. `File.type` sätts av webbläsaren och
 * kan förfalskas, så den används bara som en första gallring i klienten.
 */
export function detectImageMimeType(bytes: Uint8Array): string | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) {
    return "image/webp";
  }
  if (startsWith(bytes, [0x66, 0x74, 0x79, 0x70], 4)) {
    const brand = String.fromCharCode(...bytes.slice(8, 12));
    if (brand === "avif" || brand === "avis") return "image/avif";
  }
  return null;
}

export async function getOwnedListingForMedia(input: {
  organizationId: string;
  listingId: string;
  unitId: string;
}): Promise<{ id: string; slug: string; unitId: string } | null> {
  const { data, error } = await createAdminClient()
    .from("Listing")
    .select("id,slug,unitId")
    .eq("id", input.listingId)
    .eq("unitId", input.unitId)
    .eq("organizationId", input.organizationId)
    .maybeSingle();
  if (error) throw new Error(`Annonsen kunde inte verifieras (${error.code}).`);
  return data;
}

export async function uploadListingMedia(input: {
  organizationId: string;
  unitId: string;
  listingId?: string;
  media: ListingMediaUpload[];
}): Promise<{ uploaded: number; failed: string[]; uploadedIds: string[]; failedIds: string[] }> {
  if (input.media.length === 0) return { uploaded: 0, failed: [], uploadedIds: [], failedIds: [] };

  const admin = createAdminClient();
  const { data: unit, error: unitError } = await admin.from("Unit").select("id")
    .eq("id", input.unitId).eq("organizationId", input.organizationId).maybeSingle();
  if (unitError || !unit) throw new Error("Objektet kunde inte verifieras för mediauppladdning.");

  async function linked(mediaId: string) {
    if (!input.listingId) return true;
    const { data,error } = await admin.from("ListingMedia").select("id").eq("listingId",input.listingId).eq("mediaId",mediaId).maybeSingle();
    if (error) throw error;
    return Boolean(data);
  }
  const staging = admin.storage.from(LISTING_STAGE_BUCKET);
  const failed: string[] = [];
  const uploadedIds: string[] = [];
  const failedIds: string[] = [];
  const failFile = (file: ListingMediaUpload) => { failed.push(file.name); failedIds.push(file.id); };
  async function clearStage(id: string) {
    try { await staging.remove([id]); }
    catch (error) { console.error("FaddeBo listing stage cleanup failed after finalization", error); }
  }

  for (const file of input.media) {
    try {
      const { data: existing, error: existingError } = await admin.from("UnitMedia")
        .select("id,kind,storageKey").eq("id", file.id).eq("unitId", input.unitId).maybeSingle();
      if (existingError) throw existingError;
      if (existing) {
        if (!await linked(file.id)) throw new Error("Media belongs to another gallery");
        const expectedKey = `${input.organizationId}/${input.unitId}/${file.kind.toLowerCase()}/${file.id}.${extensionFor(file.type)}`;
        if (existing.storageKey !== expectedKey || existing.kind !== file.kind) throw new Error("Media identity differs from the upload");
        const stored = await admin.storage.from(BUCKET).download(expectedKey);
        if (stored.error || !stored.data || stored.data.size !== file.size || stored.data.size > LISTING_MEDIA_MAX_BYTES) {
          throw new Error("The saved media file is unavailable");
        }
        const storedBytes = Buffer.from(await stored.data.arrayBuffer());
        if (detectImageMimeType(storedBytes) !== file.type) throw new Error("The saved media file has changed");
        // A retained stage is the exact operation's retry evidence. A stage may
        // already be absent after an earlier acknowledged success.
        const staged = await staging.download(file.id);
        if (staged.error && Number(staged.error.status) !== 404
            && !["404", "NoSuchKey"].includes(String(staged.error.statusCode))) throw staged.error;
        if (staged.data && !Buffer.from(await staged.data.arrayBuffer()).equals(storedBytes)) {
          throw new Error("The retried media file differs from the saved file");
        }
        uploadedIds.push(file.id);
        await clearStage(file.id);
        continue;
      }
      const { data: staged, error: downloadError } = await staging.download(file.id);
      if (downloadError || !staged) throw downloadError ?? new Error("Staged media missing");
      if (staged.size !== file.size || staged.size > LISTING_MEDIA_MAX_BYTES) {
        failFile(file); await clearStage(file.id); continue;
      }
      const buffer = Buffer.from(await staged.arrayBuffer());
      const detectedType = detectImageMimeType(buffer);
      if (detectedType !== file.type) {
        failFile(file); await clearStage(file.id); continue;
      }

      const { kind } = file;
      const storageKey = `${input.organizationId}/${input.unitId}/${kind.toLowerCase()}/${file.id}.${extensionFor(detectedType)}`;
      // Register recovery before creating permanent bytes. The adoption RPC
      // locks and removes this same queue row atomically with UnitMedia.
      const { error: recoveryError } = await admin.rpc("register_listing_media_recovery", {
        p_organization_id: input.organizationId, p_unit_id: input.unitId,
        p_media_id: file.id, p_kind: kind, p_storage_key: storageKey,
      });
      if (recoveryError) throw recoveryError;
      const { error: uploadError } = await admin.storage.from(BUCKET)
        .upload(storageKey, buffer, { contentType: detectedType, upsert: false });
      if (uploadError) {
        const stored = await admin.storage.from(BUCKET).download(storageKey);
        if (stored.error || !stored.data || !Buffer.from(await stored.data.arrayBuffer()).equals(buffer)) throw uploadError;
      }

      const { error: mediaError } = await admin.rpc(input.listingId ? "append_listing_media_for_listing" : "append_listing_media", {
        p_organization_id: input.organizationId, p_unit_id: input.unitId, ...(input.listingId ? { p_listing_id: input.listingId } : {}),
        p_media_id: file.id, p_kind: kind, p_storage_key: storageKey,
      });
      if (mediaError) {
        // A failed response cannot prove a rollback. Check the stable media ID;
        // never remove an unverified permanent object after an uncertain commit.
        const { data: committed, error: checkError } = await admin.from("UnitMedia")
          .select("id,storageKey").eq("id", file.id).eq("unitId", input.unitId).maybeSingle();
        if (checkError || !committed || committed.storageKey !== storageKey || !await linked(file.id)) throw mediaError;
      }
      uploadedIds.push(file.id);
      await clearStage(file.id);
    } catch (error) {
      console.error("FaddeBo listing media finalization failed", error);
      failFile(file);
    }
  }
  return { uploaded: uploadedIds.length, failed, uploadedIds, failedIds };
}
