import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

export async function removeQueuedListingMedia(storageKey: string, attempts = 0): Promise<boolean> {
  const admin = createAdminClient();
  const storage = admin.storage.from("listing-media");
  const queue = () => admin.from("ListingMediaDeletion");
  let absent = false;
  try {
    const { error } = await storage.remove([storageKey]);
    if (!error) absent = (await storage.exists(storageKey)).data === false;
  } catch (error) {
    console.error("FaddeBo Storage deletion could not be verified", error);
  }
  if (!absent) {
    await queue().update({ attempts: attempts + 1 }).eq("storageKey", storageKey).eq("attempts", attempts);
    return false;
  }

  const { error } = await queue().delete().eq("storageKey", storageKey);
  return !error;
}

export async function retryListingMediaDeletions() {
  const { data, error } = await createAdminClient().from("ListingMediaDeletion").select("storageKey,attempts")
    .order("attempts", { ascending: true }).order("createdAt", { ascending: true }).limit(30);
  if (error) throw new Error(`Mediaraderingar kunde inte läsas (${error.code}).`);

  let removed = 0;
  for (const row of data) {
    if (await removeQueuedListingMedia(row.storageKey, row.attempts)) removed += 1;
  }
  return { checked: data.length, removed };
}
