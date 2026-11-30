import "server-only";
import { upsertExternalInvoice, upsertExternalPayment } from "@/lib/integrations/sync";
import { parseAccountingEvent } from "@/lib/integrations/accounting-event";
import {
  applyInboundContractReference,
  applyInboundCustomerEvent,
  claimInboundAccountingWebhooks,
  findInboundWebhookConnection,
  finishInboundWebhookEvent,
  type InboundAccountingJob,
} from "@/lib/repositories/inbound-webhook-records";

class InvalidAccountingEvent extends Error {}

export async function processInboundAccountingWebhooks(eventId: string | null = null) {
  const jobs = await claimInboundAccountingWebhooks(eventId, eventId ? 1 : 3);
  const results = await Promise.allSettled(jobs.map(async (job) => {
    let processingError: string | null = null;
    let permanent = false;
    try {
      const connection = await findInboundWebhookConnection(job.provider, job.organizationId);
      if (!connection?.webhookSecret) throw new InvalidAccountingEvent();
      await processInboundEvent(job.organizationId, job.provider, job.payload);
    } catch (error) {
      permanent = error instanceof InvalidAccountingEvent;
      processingError = permanent ? "invalid_or_disabled_accounting_event" : "accounting_processing_failed";
      if (!permanent) console.error("FaddeBo accounting webhook failed", { eventId: job.id, code: processingError });
    }
    const resultSaved = await finishInboundWebhookEvent(job, processingError, permanent);
    if (!resultSaved || (processingError && !permanent)) return "failed";
    return permanent ? "discarded" : "processed";
  }));

  let processed = 0;
  let discarded = 0;
  results.forEach((result, index) => {
    if (result.status === "rejected") {
      console.error("FaddeBo accounting webhook result not saved", { eventId: jobs[index].id });
    } else if (result.value === "processed") {
      processed += 1;
    } else if (result.value === "discarded") {
      discarded += 1;
    }
  });
  return { processed, discarded, failed: jobs.length - processed - discarded };
}

async function processInboundEvent(
  organizationId: string,
  provider: string,
  envelope: InboundAccountingJob["payload"]
) {
  const parsed=parseAccountingEvent(envelope);
  if(!parsed) throw new InvalidAccountingEvent();
  switch(parsed.kind){
    case "invoice": await upsertExternalInvoice(organizationId,provider,parsed.data); return;
    case "payment": await upsertExternalPayment(organizationId,provider,parsed.data); return;
    case "customer": await applyInboundCustomerEvent({organizationId,provider,externalId:parsed.data.externalId,data:parsed.data}); return;
    case "contract": await applyInboundContractReference({organizationId,provider,...parsed.data}); return;
  }
}
