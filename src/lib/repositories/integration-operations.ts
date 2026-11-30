import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasSyncWork, syncCommand } from "@/lib/integrations/sync-work";

export async function applyExternalPayment(input: {
  organizationId: string;
  externalSystem: string;
  externalPaymentId: string;
  externalInvoiceId: string;
  amount: number;
  currency: string;
  paidAt: Date;
  sourceUpdatedAt?: Date;
  method?: string;
  reference?: string;
}) {
  const args = {
    p_organization_id: input.organizationId,
    p_external_system: input.externalSystem,
    p_external_payment_id: input.externalPaymentId,
    p_external_invoice_id: input.externalInvoiceId,
    p_amount: input.amount,
    p_currency: input.currency,
    p_paid_at: input.paidAt.toISOString(),
    p_method: input.method ?? null,
    p_reference: input.reference ?? null,
    p_source_updated_at: input.sourceUpdatedAt?.toISOString() ?? null,
  };
  const { data, error } = hasSyncWork()
    ? { data: await syncCommand("apply_payment", input.externalPaymentId, args), error: null }
    : await createAdminClient().rpc("apply_external_payment", args);
  if (error) throw new Error(`Betalningsimporten misslyckades (${error.code}).`);
  if (!data || !["created", "updated", "skipped", "review"].includes((data as { status?: string }).status ?? "")) {
    throw new Error("Betalningsimporten saknar en verifierbar kvittens.");
  }
  return data as { status: "created" | "updated" | "skipped" | "review"; paymentId?: string; invoiceId?: string; reason?: "currency_mismatch" | "invoice_mismatch" | "payment_source_order_conflict" };
}
