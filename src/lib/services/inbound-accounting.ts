import "server-only";
import { upsertExternalInvoice, upsertExternalPayment } from "@/lib/integrations/sync";
import type { ExternalInvoice, ExternalPayment } from "@/lib/integrations/provider";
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
      if (!permanent) console.error("FaddeBo accounting webhook failed", { eventId: job.id, error });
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
  const type = envelope.type;
  const data = envelope.data ?? {};

  if (type.startsWith("invoice.")) {
    // invoice.created / invoice.updated / invoice.sent / invoice.paid /
    // invoice.partially_paid / invoice.overdue / invoice.credited
    await upsertExternalInvoice(
      organizationId,
      provider,
      data as unknown as ExternalInvoice
    );
  } else if (type.startsWith("payment.")) {
    await upsertExternalPayment(
      organizationId,
      provider,
      data as unknown as ExternalPayment
    );
  } else if (type.startsWith("credit_note.")) {
    await upsertExternalInvoice(organizationId, provider, {
      ...(data as unknown as ExternalInvoice),
      isCreditNote: true,
    });
  } else if (type.startsWith("customer.")) {
    // Kunduppdatering: uppdatera endast om säker mappning finns.
    const externalId = String((data as { externalId?: string }).externalId ?? "");
    if (!externalId) throw new InvalidAccountingEvent();
    await applyInboundCustomerEvent({
      organizationId,
      provider,
      externalId,
      data: data as { phone?: string; address?: string },
    });
  } else if (type.startsWith("contract_reference.")) {
    const d = data as { externalContractId?: string; contractNumber?: string };
    if (!d.externalContractId || !d.contractNumber) throw new InvalidAccountingEvent();
    await applyInboundContractReference({
      organizationId,
      provider,
      externalContractId: d.externalContractId,
      contractNumber: d.contractNumber,
    });
  } else {
    throw new InvalidAccountingEvent();
  }
}
