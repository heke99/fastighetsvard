import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/** No row means no visible signing source. A false row still permits reading
 * the source, e.g. for an already signed contract. */
export async function getMySigningStatuses(contractIds: string[]) {
  const ids = [...new Set(contractIds)];
  const statuses = new Map<string, { canSign: boolean }>();
  if (!ids.length) return statuses;
  const supabase = await createServerSupabaseClient();
  for (let offset = 0; offset < ids.length; offset += 100) {
    const params = { p_contract_ids: ids.slice(offset, offset + 100) };
    let result = await supabase.rpc("current_contract_signing_statuses", params);
    // Match the single-source retry for this read-only POST.
    if (result.error && [0, 502, 503, 504].includes(result.status)) {
      result = await supabase.rpc("current_contract_signing_statuses", params);
    }
    if (result.error || !Array.isArray(result.data)) throw new Error("Avtalsversionerna kunde inte hämtas.");
    for (const row of result.data) statuses.set(row.contractId, { canSign: row.canSign === true });
  }
  return statuses;
}
