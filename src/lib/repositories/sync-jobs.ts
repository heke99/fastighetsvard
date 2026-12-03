import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

export type SyncDomain = "customers" | "invoices" | "payments";
export type SyncJobType = SyncDomain | "full";
export type SyncOutcome = "created" | "updated" | "skipped" | "review";
export interface SyncPhase { state?: "LOADING" | "LOADED" | "FAILED"; cursor?: string | null; failures?: number; nextAttemptAt?: string }
export interface DurableSyncJob {
  id: string; organizationId: string; connectionId: string; jobType: SyncJobType;
  status: string; claimToken: string; checkpoint: Record<string, SyncPhase>;
  itemsTotal: number; itemsProcessed: number; itemsCreated: number; itemsUpdated: number; itemsFailed: number;
  error: string | null; alreadyQueued?: boolean;
}
export interface SyncItem { id: string; domain: SyncDomain; externalId: string; payload: unknown; receipts: Record<string, unknown> }

export class SyncJobError extends Error {
  constructor(public readonly code: string, message: string) { super(message); }
}
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await createAdminClient().rpc(name, args);
  if (error) throw new SyncJobError(error.code ?? "database_error", error.message ?? "integration_sync_unavailable");
  return data as T;
}
const claim = (job: DurableSyncJob) => ({ p_job_id: job.id, p_claim_token: job.claimToken });

export function enqueueSyncJob(organizationId: string, connectionId: string, jobType: SyncJobType, actorUserId?: string) {
  return rpc<DurableSyncJob>("enqueue_integration_sync_job", { p_organization_id: organizationId, p_connection_id: connectionId,
    p_job_type: jobType, p_actor_user_id: actorUserId ?? null });
}
export function claimSyncJob(organizationId?: string, jobId?: string) {
  return rpc<DurableSyncJob | null>("claim_integration_sync_job", { p_organization_id: organizationId ?? null, p_job_id: jobId ?? null });
}
export function claimNextSyncJob(organizationId?: string, jobId?: string) {
  return rpc<DurableSyncJob | { discarded: true } | null>("claim_integration_sync_job", {
    p_organization_id: organizationId ?? null, p_job_id: jobId ?? null, p_report_discarded: true,
  });
}
export function appendSyncPage(job: DurableSyncJob, domain: SyncDomain, cursor: string | null, nextCursor: string | null, items: unknown[]) {
  return rpc<DurableSyncJob>("append_integration_sync_page", { ...claim(job), p_domain: domain, p_cursor: cursor, p_next_cursor: nextCursor, p_items: items });
}
export function failSyncPhase(job: DurableSyncJob, domain: SyncDomain, error: string, permanent: boolean) {
  return rpc<DurableSyncJob>("fail_integration_sync_phase", { ...claim(job), p_domain: domain, p_error: error, p_permanent: permanent });
}
export async function pendingSyncItems(job: DurableSyncJob, limit: number): Promise<SyncItem[]> {
  const { data, error } = await createAdminClient().from("IntegrationSyncItem")
    .select("id,domain,externalId,payload,receipts").eq("organizationId", job.organizationId).eq("jobId", job.id)
    .eq("state", "PENDING").lte("nextAttemptAt", new Date().toISOString()).order("domain").order("id").limit(limit);
  if (error) throw new SyncJobError(error.code ?? "database_error", "sync_item_read_failed");
  return (data ?? []) as SyncItem[];
}
export function finishSyncItem(job: DurableSyncJob, itemId: string, outcome: SyncOutcome | null, error?: string) {
  return rpc<boolean>("finish_integration_sync_item", { ...claim(job), p_item_id: itemId, p_outcome: outcome, p_error: error ?? null });
}
export function settleSyncJob(job: DurableSyncJob, error?: string) {
  return rpc<DurableSyncJob>("settle_integration_sync_job", { ...claim(job), p_error: error ?? null });
}
export function resumeSyncJob(organizationId: string, jobId: string, actorUserId: string) {
  return rpc<DurableSyncJob>("resume_integration_sync_job", { p_organization_id: organizationId, p_job_id: jobId, p_actor_user_id: actorUserId });
}
export async function readSyncJob(organizationId: string, jobId: string): Promise<DurableSyncJob> {
  const { data, error } = await createAdminClient().from("IntegrationSyncJob")
    .select("id,organizationId,connectionId,jobType,status,itemsTotal,itemsProcessed,itemsCreated,itemsUpdated,itemsFailed,error")
    .eq("organizationId", organizationId).eq("id", jobId).single();
  if (error) throw new SyncJobError(error.code ?? "database_error", "sync_job_read_failed");
  return data as DurableSyncJob;
}
