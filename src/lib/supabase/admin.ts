import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseSecretKey, getSupabaseUrl } from "./env";

let adminClient: SupabaseClient | undefined;

function makeAdminClient(fetcher?: typeof fetch): SupabaseClient {
  return createClient(getSupabaseUrl(), getSupabaseSecretKey(), {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { "X-Client-Info": "faddebo-server" }, fetch: fetcher },
  });
}

/** Server-only client for trusted administration and API-key integrations. */
export function createAdminClient(): SupabaseClient {
  adminClient ??= makeAdminClient();
  return adminClient;
}

/** Limit individual upstream calls where the route must reply during an outage. */
export function createAdminClientWithTimeout(timeoutMs: number): SupabaseClient {
  return makeAdminClient((input, init) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    return fetch(input, { ...init, signal });
  });
}
