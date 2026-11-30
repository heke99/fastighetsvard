import type { SupabaseClient } from "@supabase/supabase-js";

type RecoveryAuth = Pick<SupabaseClient["auth"], "getUser" | "setSession">;

/** Resolve the account of the link independently of any existing login. */
export async function resolveRecoveryAccount(auth: RecoveryAuth, hash: URLSearchParams, expectedAccount: string | null, invalidLink: boolean): Promise<string | null> {
  // An ambiguous fragment must never select a different account by parameter order.
  if (["access_token", "refresh_token", "type"].some(key => hash.getAll(key).length > 1)) return null;
  if (["access_token", "refresh_token"].some(key => hash.has(key) && !hash.get(key)?.trim())) return null;
  const accessToken = hash.get("access_token");
  const refreshToken = hash.get("refresh_token");
  if (invalidLink || hash.has("error") || hash.has("error_code") || Boolean(accessToken) !== Boolean(refreshToken)) return null;
  let linkedAccount = expectedAccount;
  if (accessToken && refreshToken) {
    if (!["recovery", "invite"].includes(hash.get("type") ?? "")) return null;
    const linked = await auth.getUser(accessToken);
    if (linked.error || !linked.data.user) return null;
    linkedAccount = linked.data.user.id;
    const established = await auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
    if (established.error || established.data.user?.id !== linkedAccount) return null;
  }
  if (!linkedAccount) return null;
  const current = await auth.getUser();
  return !current.error && current.data.user?.id === linkedAccount ? linkedAccount : null;
}
