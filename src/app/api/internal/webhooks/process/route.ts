import { processMaintenanceMailQueue } from "@/lib/services/maintenance-mail";
import { processPortalMailQueue } from "@/lib/services/portal-mail";
import { NextRequest, NextResponse } from "next/server";
import { processPendingDeliveries,processWebhookCronBatches } from "@/lib/services/webhooks";
import { processInboundAccountingWebhooks } from "@/lib/services/inbound-accounting";
import { dispatchOutboxWebhooks } from "@/lib/repositories/webhook-records";
import { cleanupMaintenanceStaging } from "@/lib/repositories/maintenance-files";
import { cleanupListingMediaStaging } from "@/lib/repositories/listing-media-staging";
import { retryListingMediaDeletions } from "@/lib/repositories/listing-media-deletion";
import { purgeExpiredTenantImportSources } from "@/lib/repositories/tenant-import-records";
import { reconcileUnsignedRentalReservations } from "@/lib/repositories/rental-operations";
import { readOperationalQueueHealth } from "@/lib/repositories/operational-queue-health";
import { processIntegrationSyncQueue } from "@/lib/integrations/sync-worker";

function isCronRequest(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET;
  return Boolean(cronSecret && req.headers.get("authorization") === `Bearer ${cronSecret}`);
}

function forbidden() {
  return NextResponse.json(
    { error: { code: "forbidden", message: "Behörighet saknas." } },
    { status: 403 }
  );
}

function logCount(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

async function processWebhookQueue(cron=false) {
  const outbound = async () => {
    let outbox: Awaited<ReturnType<typeof dispatchOutboxWebhooks>> | null = null;
    try {
      outbox = await dispatchOutboxWebhooks();
    } catch (error) {
      console.error("FaddeBo webhook outbox could not be dispatched", error);
    }
    return { ...await (cron?processWebhookCronBatches():processPendingDeliveries()), outbox };
  };

  const [result, accounting, maintenanceMail, portalMail, integrationSync] = await Promise.all([
    outbound(),
    processInboundAccountingWebhooks().catch(() => {
      console.error("FaddeBo inbound accounting queue could not be processed");
      return null;
    }),
    processMaintenanceMailQueue().catch((error) => {
      console.error("FaddeBo maintenance email queue could not be processed", error);
      return null;
    }),
    processPortalMailQueue().catch(() => {
      console.error("FaddeBo portal email queue could not be processed");
      return null;
    }),
    processIntegrationSyncQueue().catch(() => {
      console.error("FaddeBo integration sync queue could not be processed");
      return null;
    }),
  ]);
  return NextResponse.json(
    { data: { ...result, accounting, maintenanceMail, portalMail, integrationSync } },
    { status: result.outbox && result.outbox.failed === 0 && accounting && maintenanceMail && portalMail && integrationSync && integrationSync.failed === 0 ? 200 : 503 },
  );
}

export async function GET(req: NextRequest) {
  if (!isCronRequest(req)) return forbidden();
  const startedAt = performance.now();
  const [response, listingCleanup, listingStagingCleanup, maintenanceCleanup, importCleanup, reservationExpiry] = await Promise.all([
    processWebhookQueue(true),
    retryListingMediaDeletions().catch((error) => { console.error("FaddeBo listing-media cleanup failed", error); return null; }),
    cleanupListingMediaStaging().catch((error) => { console.error("FaddeBo listing staging cleanup failed", error); return null; }),
    cleanupMaintenanceStaging().catch((error) => { console.error("FaddeBo maintenance staging cleanup failed", error); return null; }),
    purgeExpiredTenantImportSources().catch(() => { console.error("FaddeBo expired import source cleanup failed"); return null; }),
    reconcileUnsignedRentalReservations().catch(() => { console.error("FaddeBo rental reservation expiry failed"); return null; }),
  ]);
  const [payload, queueHealth] = await Promise.all([
    response.json(),
    readOperationalQueueHealth().catch(() => {
      console.error("FaddeBo queue health snapshot could not be read");
      return null;
    }),
  ]);
  const cleanupOk = listingCleanup !== null && listingCleanup.removed === listingCleanup.checked
    && listingStagingCleanup !== null && listingStagingCleanup.removed === listingStagingCleanup.checked
    && maintenanceCleanup !== null && importCleanup !== null && reservationExpiry !== null;
  const status = response.ok && cleanupOk ? 200 : 503;
  const result = NextResponse.json({ ...payload, queueHealth, cleanup: { listing: listingCleanup, listingStaging: listingStagingCleanup, maintenance: maintenanceCleanup, importSourcesRemoved: importCleanup, reservationExpiry } }, { status });
  console.info(JSON.stringify({
    event: "faddebo.cron.completed",
    status,
    durationMs: Math.round(performance.now() - startedAt),
    queueResponseOk: response.ok,
    queueHealth,
    cleanupOk,
    webhooksDelivered: logCount(payload.data?.delivered),
    webhooksFailed: logCount(payload.data?.failed),
    outboxProcessed: logCount(payload.data?.outbox?.processed),
    outboxDeliveries: logCount(payload.data?.outbox?.deliveries),
    outboxFailed: logCount(payload.data?.outbox?.failed),
    accountingProcessed: logCount(payload.data?.accounting?.processed),
    accountingDiscarded: logCount(payload.data?.accounting?.discarded),
    accountingFailed: logCount(payload.data?.accounting?.failed),
    maintenanceMailSent: logCount(payload.data?.maintenanceMail?.sent),
    maintenanceMailFailed: logCount(payload.data?.maintenanceMail?.failed),
    portalMailEnabled: payload.data?.portalMail?.enabled === true,
    portalMailSent: logCount(payload.data?.portalMail?.sent),
    portalMailSkipped: logCount(payload.data?.portalMail?.skipped),
    portalMailFailed: logCount(payload.data?.portalMail?.failed),
    integrationSyncProcessed: logCount(payload.data?.integrationSync?.processed),
    integrationSyncFailed: logCount(payload.data?.integrationSync?.failed),
    listingChecked: logCount(listingCleanup?.checked),
    listingRemoved: logCount(listingCleanup?.removed),
    listingStagingChecked: logCount(listingStagingCleanup?.checked),
    listingStagingRemoved: logCount(listingStagingCleanup?.removed),
    maintenanceStagingRemoved: logCount(maintenanceCleanup?.removed),
    importSourcesRemoved: logCount(importCleanup),
    reservationExpiryChecked: logCount(reservationExpiry?.checked),
    reservationsExpired: logCount(reservationExpiry?.expired),
    reservationsRequiringReview: logCount(reservationExpiry?.requiresReview),
  }));
  return result;
}

export async function POST(req: NextRequest) {
  if (!isCronRequest(req)) return forbidden();

  return processWebhookQueue();
}
