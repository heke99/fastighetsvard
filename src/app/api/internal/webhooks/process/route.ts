import { processMaintenanceMailQueue } from "@/lib/services/maintenance-mail";
import { NextRequest, NextResponse } from "next/server";
import { processPendingDeliveries,processWebhookCronBatches } from "@/lib/services/webhooks";
import { processInboundAccountingWebhooks } from "@/lib/services/inbound-accounting";
import { getCurrentUser } from "@/lib/auth";
import { dispatchOutboxWebhooks } from "@/lib/repositories/webhook-records";
import { cleanupMaintenanceStaging } from "@/lib/repositories/maintenance-files";
import { retryListingMediaDeletions } from "@/lib/repositories/listing-media-deletion";
import { hasPermission } from "@/lib/permissions";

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

  const [result, accounting, maintenanceMail] = await Promise.all([
    outbound(),
    processInboundAccountingWebhooks(),
    processMaintenanceMailQueue().catch((error) => {
      console.error("FaddeBo maintenance email queue could not be processed", error);
      return null;
    }),
  ]);
  return NextResponse.json(
    { data: { ...result, accounting, maintenanceMail } },
    { status: result.outbox && maintenanceMail ? 200 : 503 },
  );
}

export async function GET(req: NextRequest) {
  if (!isCronRequest(req)) return forbidden();
  const [response, listingCleanup, maintenanceCleanup] = await Promise.all([
    processWebhookQueue(true),
    retryListingMediaDeletions().catch((error) => { console.error("FaddeBo listing-media cleanup failed", error); return null; }),
    cleanupMaintenanceStaging().catch((error) => { console.error("FaddeBo maintenance staging cleanup failed", error); return null; }),
  ]);
  const payload = await response.json();
  const cleanupOk = listingCleanup !== null && listingCleanup.removed === listingCleanup.checked && maintenanceCleanup !== null;
  return NextResponse.json({ ...payload, cleanup: { listing: listingCleanup, maintenance: maintenanceCleanup } }, {status: response.ok && cleanupOk ? 200 : 503});
}

export async function POST(req: NextRequest) {
  if (!isCronRequest(req)) {
    const user = await getCurrentUser();
    if (!user || !user.roleSlugs.includes("superadmin") || !hasPermission(user.permissions, "webhooks", "update")) {
      return forbidden();
    }
  }

  return processWebhookQueue();
}
