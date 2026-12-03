import "server-only";
import { z } from "zod";
import { parseAccountingEvent, id, sourceTimestamp } from "./accounting-event";
import type { AccountingProvider } from "./provider";
import { getProviderForConnection, syncCustomerRecord, upsertExternalInvoice, upsertExternalPayment } from "./sync";
import { withSyncWork } from "./sync-work";
import {
  appendSyncPage, claimNextSyncJob, failSyncPhase, finishSyncItem, pendingSyncItems, settleSyncJob, SyncJobError,
  type DurableSyncJob, type SyncDomain, type SyncItem, type SyncOutcome,
} from "@/lib/repositories/sync-jobs";

const PAGE_SIZE = 50;
const ROW_BATCH_SIZE = 20;
const customerSchema = z.object({ externalId: id, name: z.string().max(500), customerNumber: id.optional(),
  email: z.string().max(320).optional(), phone: z.string().max(30).optional(), personalNumber: z.string().max(30).optional(),
  orgNumber: z.string().max(30).optional(), address: z.string().max(500).optional(), postalCode: z.string().max(30).optional(),
  city: z.string().max(100).optional(), sourceUpdatedAt: sourceTimestamp.optional(), sourceVersion: z.string().max(500).optional() });

function safeFailure(error: unknown): string {
  if (error instanceof SyncJobError) return /^[A-Z0-9]{5}$/.test(error.code) ? `database_${error.code}` : "database_unavailable";
  return error instanceof Error && /invalid_sync|pagination_required|source_configuration_changed/.test(error.message)
    ? "invalid_source_page" : "source_unavailable";
}
function lostClaim(error: unknown) {
  return error instanceof SyncJobError && error.message.includes("integration_sync_lease_lost");
}

/** Providers without cursor support may only return a single bounded page. */
export async function fetchSyncSourcePage(provider: AccountingProvider, domain: SyncDomain, cursor: string | null, timeoutMs = 10000) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const request = async () => provider.fetchSyncPage ? provider.fetchSyncPage(domain, cursor, PAGE_SIZE) : {
    items: domain === "customers" ? await provider.fetchCustomers() : domain === "invoices" ? await provider.fetchInvoices() : await provider.fetchPayments(),
    nextCursor: null,
  };
  const page = await Promise.race([request(), new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("sync_source_timeout")), Math.max(1, timeoutMs));
  })]).finally(() => clearTimeout(timer));
  if (!Array.isArray(page.items) || page.items.length > (provider.fetchSyncPage ? PAGE_SIZE : 100)
    || (!provider.fetchSyncPage && cursor !== null) || (page.nextCursor !== null && (typeof page.nextCursor !== "string" || !page.nextCursor || page.nextCursor.length > 2000))
    || (page.nextCursor !== null && page.nextCursor === cursor)) throw new Error("provider_pagination_required_or_invalid_sync_page");
  return page;
}

async function processItem(job: DurableSyncJob, providerName: string, item: SyncItem): Promise<SyncOutcome> {
  return withSyncWork({ jobId: job.id, claimToken: job.claimToken, itemId: item.id }, async () => {
    if (item.domain === "customers") {
      const parsed = customerSchema.safeParse(item.payload);
      if (!parsed.success) throw new Error("invalid_sync_source_row");
      return syncCustomerRecord(job.organizationId, providerName, parsed.data, job.id);
    }
    const event = parseAccountingEvent({ type: item.domain === "invoices" ? "invoice.updated" : "payment.updated", data: item.payload });
    if (!event || (event.kind !== "invoice" && event.kind !== "payment")) throw new Error("invalid_sync_source_row");
    return event.kind === "invoice"
      ? upsertExternalInvoice(job.organizationId, providerName, event.data, { syncJobId: job.id })
      : upsertExternalPayment(job.organizationId, providerName, event.data, { syncJobId: job.id });
  });
}

/** Time- and row-bounded. A killed process leaves an expiring durable lease. */
export async function processIntegrationSyncQueue(options: { organizationId?: string; jobId?: string; maxJobs?: number; budgetMs?: number } = {}) {
  const deadline = performance.now() + Math.min(20000, Math.max(100, options.budgetMs ?? 15000));
  const maximumJobs = Math.min(5, Math.max(1, options.maxJobs ?? 3));
  const result = { claimed: 0, completed: 0, pending: 0, failed: 0, processed: 0 };
  for (let index = 0; index < maximumJobs && performance.now() < deadline; index++) {
    const claimed = await claimNextSyncJob(options.organizationId, options.jobId);
    if (!claimed) break;
    if ("discarded" in claimed) {
      result.failed++;
      continue;
    }
    let job = claimed;
    result.claimed++;
    try {
      const { provider, connection } = await getProviderForConnection(job.connectionId, job.organizationId);
      const domains: SyncDomain[] = job.jobType === "full" ? ["customers", "invoices", "payments"] : [job.jobType];
      let cycles = 0;
      while (performance.now() < deadline && cycles++ < 20) {
        let progressed = false;
        const domain = domains.find(candidate => {
          const phase = job!.checkpoint[candidate];
          return (!phase?.state || phase.state === "LOADING") && (!phase?.nextAttemptAt || Date.parse(phase.nextAttemptAt) <= Date.now());
        });
        if (domain) {
          try {
            const cursor = job.checkpoint[domain]?.cursor ?? null;
            const page = await fetchSyncSourcePage(provider, domain, cursor, Math.min(10000, deadline - performance.now()));
            job = await appendSyncPage(job, domain, cursor, page.nextCursor, page.items);
          } catch (error) {
            if (lostClaim(error)) throw error;
            const permanent = error instanceof SyncJobError ? error.code === "22023" || error.code === "42501"
              : error instanceof Error && /pagination_required|invalid_sync/.test(error.message);
            job = await failSyncPhase(job, domain, safeFailure(error), permanent);
          }
          progressed = true;
        }
        const items = await pendingSyncItems(job, ROW_BATCH_SIZE);
        for (const item of items) {
          if (performance.now() >= deadline) break;
          try {
            const outcome = await processItem(job, connection.provider, item);
            await finishSyncItem(job, item.id, outcome);
            result.processed++;
          } catch (error) {
            if (lostClaim(error)) throw error;
            await finishSyncItem(job, item.id, null,
              error instanceof Error && error.message === "invalid_sync_source_row" ? "invalid_source_row" : safeFailure(error));
          }
          progressed = true;
        }
        if (!progressed) break;
      }
      const settled = await settleSyncJob(job);
      if (settled.status === "COMPLETED") result.completed++;
      else if (settled.status === "PENDING") result.pending++;
      else result.failed++;
    } catch (error) {
      // A stale worker cannot release its successor's claim. If the database is
      // unreachable, the lease expires; otherwise apply a bounded retry delay.
      if (!lostClaim(error)) {
        try { await settleSyncJob(job, safeFailure(error)); } catch { /* Expiry safely recovers an unavailable database. */ }
      }
      console.error("FaddeBo integration sync worker paused", { code: safeFailure(error), leaseLost: lostClaim(error) });
      result.failed++;
    }
  }
  return result;
}
