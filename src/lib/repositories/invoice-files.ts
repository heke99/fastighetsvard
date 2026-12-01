import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { INVOICE_ARCHIVE_MAX_BYTES, downloadInvoicePdf } from "@/lib/invoice-download";
import { listProviders } from "@/lib/integrations/provider";
import { getProviderForConnection } from "@/lib/integrations/sync";

export async function listOwnedInvoiceFiles(organizationId: string, personId: string, ids: string[]) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.from("Invoice").select("id,invoiceNumber,pdfUrl,isCreditNote")
    .eq("organizationId", organizationId).eq("personId", personId).in("id", ids);
  if (error) throw new Error("Fakturorna kunde inte läsas.");
  return (data ?? []) as { id: string; invoiceNumber: string; pdfUrl: string | null; isCreditNote: boolean }[];
}

export class InvoiceFileUnavailable extends Error {
  constructor(public readonly invoiceNumber: string, public readonly missing = false) {
    super("invoice_pdf_unavailable");
  }
}

export async function loadOwnedInvoicePdf(organizationId: string, invoice: Awaited<ReturnType<typeof listOwnedInvoiceFiles>>[number]) {
  const admin = createAdminClient();
  try {
    const providers = listProviders();
    if (providers.length) {
      const refs = await admin.from("ExternalReference").select("externalSystem,externalId")
        .eq("organizationId", organizationId).eq("invoiceId", invoice.id).eq("entityType", invoice.isCreditNote ? "credit_note" : "invoice")
        .in("externalSystem", providers).limit(2);
      if (refs.error) throw refs.error;
      if (refs.data?.length === 1) {
        const [ref] = refs.data;
        const connections = await admin.from("IntegrationConnection").select("id")
          .eq("organizationId", organizationId).eq("provider", ref.externalSystem).eq("isActive", true).limit(2);
        if (connections.error) throw connections.error;
        if (connections.data?.length === 1) {
          const { provider } = await getProviderForConnection(connections.data[0].id, organizationId);
          const pdf = await provider.fetchInvoicePdf(ref.externalId);
          if (pdf) {
            if (pdf.length > INVOICE_ARCHIVE_MAX_BYTES || pdf.length < 8 || pdf.subarray(0, 5).toString("ascii") !== "%PDF-") {
              throw new Error("invalid_provider_pdf");
            }
            return pdf;
          }
        }
      }
    }
    if (!invoice.pdfUrl) throw new InvoiceFileUnavailable(invoice.invoiceNumber, true);
    return await downloadInvoicePdf(invoice.pdfUrl);
  } catch (error) {
    if (error instanceof InvoiceFileUnavailable) throw error;
    throw new InvoiceFileUnavailable(invoice.invoiceNumber);
  }
}
