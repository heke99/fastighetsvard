import "server-only";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

const TABLE = "MaintenanceUploadRecovery";
const BUCKET = "maintenance-files";
const after = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

/** Call before permanent writes. The Document trigger adopts the key atomically. */
export async function reserveMaintenanceUpload(storageKey: string) {
  const { error } = await createAdminClient().from(TABLE).upsert({
    storageKey, notBefore: after(3), claimToken: null, removed: false,
  }, { onConflict: "storageKey" });
  if (error) throw new Error("Bilagans lagring kunde inte förberedas.");
}

export async function cleanupMaintenanceUploads() {
  const client = createAdminClient();
  const now = new Date().toISOString();
  const due = await client.from(TABLE).select("storageKey,notBefore,removed")
    .lt("notBefore", now).order("notBefore").limit(30);
  if (due.error) throw due.error;
  let failed = 0;
  for (const { storageKey, notBefore, removed } of due.data ?? []) {
    try {
      if (removed) {
        const expired = await client.from(TABLE).delete().eq("storageKey", storageKey)
          .eq("removed", true).eq("notBefore", notBefore);
        if (expired.error) throw expired.error;
        continue;
      }
      if (typeof storageKey !== "string" || storageKey.split("/").some(part => !part || part === "." || part === ".." || /[\\%\x00-\x1f]/.test(part))) {
        throw new Error("Invalid recovery key");
      }
      // Compare-and-swap. A new reservation changes the deadline. Once a key
      // is claimed, adoption is fenced even during a worker restart.
      const claimToken = randomUUID();
      const claim = await client.from(TABLE).update({ claimToken, notBefore: after(1) })
        .eq("storageKey", storageKey).eq("notBefore", notBefore).eq("removed", false).select("storageKey").maybeSingle();
      if (claim.error) throw claim.error;
      if (!claim.data) continue;
      const linked = await client.from("Document").select("id")
        .eq("storageBucket", BUCKET).eq("storageKey", storageKey).limit(1);
      if (linked.error || !Array.isArray(linked.data)) throw new Error("Document lookup failed");
      if (linked.data.length) {
        const cleared = await client.from(TABLE).delete().eq("storageKey", storageKey).eq("claimToken", claimToken);
        if (cleared.error) throw cleared.error;
        continue;
      }
      const storage = client.storage.from(BUCKET);
      const deletion = await storage.remove([storageKey]);
      if (deletion.error) throw deletion.error;
      const check = await storage.info(storageKey);
      if (check.data || !check.error || !(Number(check.error.status) === 404 ||
        (Number(check.error.status) === 400 && ["404","NoSuchKey"].includes(String(check.error.statusCode))))) {
        throw new Error("Unconfirmed removal");
      }
      const result = await client.from(TABLE).update({ removed: true, notBefore: after(24) })
        .eq("storageKey", storageKey).eq("claimToken", claimToken);
      if (result.error) throw result.error;
    } catch { failed += 1; }
  }
  if (failed) throw new Error(`${failed} bilagor behöver kontrolleras på nytt.`);
}
