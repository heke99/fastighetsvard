import { paymentSyncSchema } from "@/lib/api/accounting-sync-input";
import { withApiAuth, parseJsonBody, withIdempotency } from "@/lib/api/helpers";
import { upsertExternalPayment } from "@/lib/integrations/sync";
import { audit } from "@/lib/audit";
import { summarizeSyncBatch } from "@/lib/api/sync-batch";

/**
 * POST /api/v1/payments/sync
 * Extern push av betalningar. Idempotent per externt betalnings-ID.
 */

export const POST = withApiAuth("payments:write", async (req, ctx) => {
  const bodyText = await req.text();
  return withIdempotency(req, ctx, bodyText, async () => {
    const input = parseJsonBody(bodyText, paymentSyncSchema);
    const results: { external_id: string; external_system: string; result: string }[] = [];

    for (const p of input.payments) {
      try {
        const result = await upsertExternalPayment(ctx.organizationId, p.external_system, {
          externalId: p.external_id,
          externalInvoiceId: p.external_invoice_id,
          amount: p.amount,
          currency: p.currency,
          paidAt: p.paid_at,
          sourceUpdatedAt: p.source_updated_at,
          method: p.method,
          reference: p.reference,
        });
        results.push({ external_id: p.external_id, external_system: p.external_system, result });
      } catch (e) {
        results.push({
          external_id: p.external_id,
          external_system: p.external_system,
          result: "error",
        });
      }
    }

    await audit({
      organizationId: ctx.organizationId,
      actorType: "api_key",
      actorId: ctx.apiKey.id,
      action: "payment_sync_push",
      entityType: "payment",
      after: { count: input.payments.length },
      correlationId: ctx.correlationId,
    });

    return summarizeSyncBatch(results);
  });
});
