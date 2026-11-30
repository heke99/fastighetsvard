import { invoiceSyncSchema } from "@/lib/api/accounting-sync-input";
import { withApiAuth, parseJsonBody, withIdempotency } from "@/lib/api/helpers";
import { upsertExternalInvoice } from "@/lib/integrations/sync";
import { audit } from "@/lib/audit";
import { summarizeSyncBatch } from "@/lib/api/sync-batch";

/**
 * POST /api/v1/invoices/sync
 * Extern push av fakturor från bokföringssystem. Idempotent:
 * samma externa faktura (system + externt id) skapar aldrig dubbletter.
 */

export const POST = withApiAuth("invoices:write", async (req, ctx) => {
  const bodyText = await req.text();
  return withIdempotency(req, ctx, bodyText, async () => {
    const input = parseJsonBody(bodyText, invoiceSyncSchema);
    const results: { external_id: string; external_system: string; result: string }[] = [];

    for (const inv of input.invoices) {
      try {
        const result = await upsertExternalInvoice(ctx.organizationId, inv.external_system, {
          externalId: inv.external_id,
          invoiceNumber: inv.invoice_number,
          externalCustomerId: inv.external_customer_id,
          externalContractId: inv.external_contract_id,
          invoiceDate: inv.invoice_date,
          dueDate: inv.due_date,
          periodStart: inv.period_start,
          periodEnd: inv.period_end,
          totalAmount: inv.total_amount,
          vatAmount: inv.vat_amount,
          paidAmount: inv.paid_amount,
          currency: inv.currency,
          status: inv.status,
          ocr: inv.ocr,
          bankgiro: inv.bankgiro,
          reference: inv.reference,
          isCreditNote: inv.is_credit_note,
          creditsExternalInvoiceId: inv.credits_external_invoice_id,
          sourceVersion: inv.source_version,
          sourceUpdatedAt: inv.source_updated_at,
          lines: inv.lines?.map((l) => ({
            description: l.description,
            quantity: l.quantity,
            unitPrice: l.unit_price,
            vatRate: l.vat_rate,
            amount: l.amount,
          })),
        });
        results.push({ external_id: inv.external_id, external_system: inv.external_system, result });
      } catch (e) {
        results.push({
          external_id: inv.external_id,
          external_system: inv.external_system,
          result: "error",
        });
      }
    }

    await audit({
      organizationId: ctx.organizationId,
      actorType: "api_key",
      actorId: ctx.apiKey.id,
      action: "invoice_sync_push",
      entityType: "invoice",
      after: { count: input.invoices.length },
      correlationId: ctx.correlationId,
    });

    return summarizeSyncBatch(results);
  });
});
