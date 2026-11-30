import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { SyncJobError } from "@/lib/repositories/sync-jobs";

export interface SyncWorkContext { jobId: string; claimToken: string; itemId: string }
const context = new AsyncLocalStorage<SyncWorkContext>();

/** Internal worker scope. Ordinary API/webhook commands retain their own receipts. */
export function withSyncWork<T>(work: SyncWorkContext, execute: () => Promise<T>): Promise<T> {
  return context.run(work, execute);
}

export function hasSyncWork(): boolean { return Boolean(context.getStore()); }

export async function syncCommand<T>(operation: string, identity: string, args: Record<string, unknown>): Promise<T> {
  const work = context.getStore();
  if (!work) throw new Error("integration_sync_context_missing");
  const { data, error } = await createAdminClient().rpc("execute_integration_sync_command", {
    p_job_id: work.jobId, p_claim_token: work.claimToken, p_item_id: work.itemId,
    p_command_key: `${operation}:${createHash("sha256").update(identity).digest("hex")}`,
    p_operation: operation, p_args: args,
  });
  if (error) throw new SyncJobError(error.code ?? "database_error", error.message ?? "integration_sync_command_failed");
  return data as T;
}
