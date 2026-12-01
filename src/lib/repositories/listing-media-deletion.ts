import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

type DeletionClaim = { storageKey: string; claimToken: string; attempts: number };

function isMissingStorageObject(error: { status?: number; statusCode?: string } | null): boolean {
  if (!error) return false;
  const status = Number(error.status);
  return status === 404 || (status === 400 && (error.statusCode === "404" || error.statusCode === "NoSuchKey"));
}

async function claimDeletions(storageKey?: string): Promise<DeletionClaim[]> {
  const { data, error } = await createAdminClient().rpc("claim_listing_media_deletions", {
    p_limit: storageKey ? 1 : 30,
    p_storage_key: storageKey ?? null,
  });
  if (error) throw new Error(`Mediaraderingar kunde inte reserveras (${error.code}).`);
  const limit = storageKey ? 1 : 30;
  if (!Array.isArray(data) || data.length > limit) throw new Error("Mediaraderingskön gav ett ogiltigt svar.");
  const keys = new Set<string>();
  for (const row of data) {
    const key = row?.storageKey;
    if (typeof key !== "string" || !key || /[\x00-\x1f\x7f\\]/.test(key)
        || key.split("/").some(part => !part || part === "." || part === "..")
        || (storageKey !== undefined && key !== storageKey) || keys.has(key)
        || typeof row.claimToken !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(row.claimToken)
        || !Number.isSafeInteger(row.attempts) || row.attempts < 0) {
      throw new Error("Mediaraderingskön gav en ogiltig reservation.");
    }
    keys.add(key);
  }
  return data as DeletionClaim[];
}

async function removeClaimedMedia(claim: DeletionClaim): Promise<boolean> {
  const { storageKey, claimToken } = claim;
  const admin = createAdminClient();
  const storage = admin.storage.from("listing-media");
  let absent = false;
  try {
    const { error } = await storage.remove([storageKey]);
    if (!error) {
      const result = await storage.exists(storageKey);
      // HEAD can hide the Storage error body behind a generic HTTP400. Resolve
      // only that ambiguous response with a small metadata GET, never a file
      // download. An explicit missing-object code is required before completion.
      absent = result.data === false && (!result.error || isMissingStorageObject(result.error));
      if (!absent && result.data === false && Number(result.error?.status) === 400) {
        const metadata = await storage.info(storageKey);
        absent = metadata.data === null && isMissingStorageObject(metadata.error);
      }
    }
  } catch (error) {
    console.error("FaddeBo Storage deletion could not be verified", error);
  }

  // Token fencing prevents a delayed worker from deleting a queue entry or
  // releasing a newer worker's lease after its own lease has expired.
  const { data, error } = await admin.rpc("finish_listing_media_deletion", {
    p_storage_key: storageKey,
    p_claim_token: claimToken,
    p_absent: absent,
  });
  return absent && !error && data === true;
}

/** Called after UnitMedia deletion has atomically queued an immediately due key. */
export async function removeQueuedListingMedia(storageKey: string): Promise<boolean> {
  try {
    const [claim] = await claimDeletions(storageKey);
    return claim ? await removeClaimedMedia(claim) : false;
  } catch (error) {
    console.error("FaddeBo immediate media cleanup deferred", error);
    return false;
  }
}

export async function retryListingMediaDeletions() {
  const claims = await claimDeletions();
  let removed = 0;
  for (const claim of claims) {
    try { if (await removeClaimedMedia(claim)) removed += 1; }
    catch (error) { console.error("FaddeBo media cleanup acknowledgement deferred", error); }
  }
  return { checked: claims.length, removed };
}
