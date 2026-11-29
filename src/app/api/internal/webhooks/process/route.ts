import { processMaintenanceMailQueue } from "@/lib/services/maintenance-mail";
import { processPortalMailQueue } from "@/lib/services/portal-mail";
import { NextRequest, NextResponse } from "next/server";
import { processPendingDeliveries,processWebhookCronBatches } from "@/lib/services/webhooks";
import { processInboundAccountingWebhooks } from "@/lib/services/inbound-accounting";
import { dispatchOutboxWebhooks } from "@/lib/repositories/webhook-records";
import { cleanupMaintenanceStaging } from "@/lib/repositories/maintenance-files";
import { retryListingMediaDeletions } from "@/lib/repositories/listing-media-deletion";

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

  const [result, accounting, maintenanceMail, portalMail] = await Promise.all([
    outbound(),
    processInboundAccountingWebhooks(),
    processMaintenanceMailQueue().catch((error) => {
      console.error("FaddeBo maintenance email queue could not be processed", error);
      return null;
    }),
    processPortalMailQueue().catch(() => {
      console.error("FaddeBo portal email queue could not be processed");
      return null;
    }),
  ]);
  return NextResponse.json(
    { data: { ...result, accounting, maintenanceMail, portalMail } },
    { status: result.outbox && maintenanceMail && portalMail ? 200 : 503 },
  );
}

export async function GET(req: NextRequest) {
  if (!isCronRequest(req)) return forbidden();
  const startedAt = performance.now();
  const [response, listingCleanup, maintenanceCleanup] = await Promise.all([
    processWebhookQueue(true),
    retryListingMediaDeletions().catch((error) => { console.error("FaddeBo listing-media cleanup failed", error); return null; }),
    cleanupMaintenanceStaging().catch((error) => { console.error("FaddeBo maintenance staging cleanup failed", error); return null; }),
  ]);
  const payload = await response.json();
  const cleanupOk = listingCleanup !== null && listingCleanup.removed === listingCleanup.checked && maintenanceCleanup !== null;
  const status = response.ok && cleanupOk ? 200 : 503;
  const result = NextResponse.json({ ...payload, cleanup: { listing: listingCleanup, maintenance: maintenanceCleanup } }, { status });
  console.info(JSON.stringify({
    event: "faddebo.cron.completed",
    status,
    durationMs: Math.round(performance.now() - startedAt),
    queueResponseOk: response.ok,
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
    listingChecked: logCount(listingCleanup?.checked),
    listingRemoved: logCount(listingCleanup?.removed),
    maintenanceStagingRemoved: logCount(maintenanceCleanup?.removed),
  }));
  return result;
}

export async function POST(req: NextRequest) {
  if (!isCronRequest(req)) return forbidden();

  return processWebhookQueue();
}
