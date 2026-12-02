import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { INVOICE_ARCHIVE_MAX_BYTES, downloadInvoicePdf } from "@/lib/invoice-download";
import { listInvoicePdfProviders } from "@/lib/integrations/provider";
import { getProviderForConnection } from "@/lib/integrations/sync";

export async function listOwnedInvoiceFiles(organizationId: string, personId: string, ids: string[]) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.from("Invoice").select("id,invoiceNumber,pdfUrl,isCreditNote")
    .eq("organizationId", organizationId).eq("personId", personId).in("id", ids);
  if (error) throw new Error("Fakturorna kunde inte läsas.");
  return (data ?? []) as { id: string; invoiceNumber: string; pdfUrl: string | null; isCreditNote: boolean }[];
}

export class InvoiceFileUnavailable extends Error {
  constructor(
    public readonly invoiceNumber: string,
    public readonly reason: "missing" | "too_large" | "unavailable" = "unavailable",
  ) {
    super("invoice_pdf_unavailable");
  }
}

type InvoicePdfIdentity = { id: string; pdfUrl: string | null; isCreditNote: boolean };
type InvoicePdfSource = { connectionId: string; externalId: string };

/** Resolve candidates only for invoices already selected through owner access. */
export async function listOwnedInvoicePdfSources(organizationId: string, invoices: InvoicePdfIdentity[]) {
  const sources = new Map<string, InvoicePdfSource>();
  const providers = listInvoicePdfProviders();
  if (providers.length === 0 || invoices.length === 0) return sources;

  const admin = createAdminClient();
  const invoiceTypes = new Map(invoices.map(invoice => [invoice.id, invoice.isCreditNote ? "credit_note" : "invoice"]));
  const [refs, connections] = await Promise.all([
    admin.from("ExternalReference").select("invoiceId,entityType,externalSystem,externalId", { count: "exact" })
      .eq("organizationId", organizationId).in("invoiceId", [...invoiceTypes.keys()]).in("externalSystem", providers)
      .in("entityType", ["invoice", "credit_note"]),
    admin.from("IntegrationConnection").select("id,provider", { count: "exact" })
      .eq("organizationId", organizationId).eq("isActive", true).in("provider", providers),
  ]);
  if (refs.error || connections.error || refs.count !== refs.data?.length || connections.count !== connections.data?.length) {
    throw new Error("invoice_pdf_source_unavailable");
  }

  const references = new Map<string, { externalSystem: string; externalId: string } | null>();
  for (const ref of refs.data) {
    if (invoiceTypes.get(ref.invoiceId) !== ref.entityType) continue;
    references.set(ref.invoiceId, references.has(ref.invoiceId) ? null : ref);
  }
  const connectionIds = new Map<string, string | null>();
  for (const connection of connections.data) {
    connectionIds.set(connection.provider, connectionIds.has(connection.provider) ? null : connection.id);
  }
  for (const [invoiceId, ref] of references) {
    if (!ref) continue;
    const connectionId = connectionIds.get(ref.externalSystem);
    if (connectionId) sources.set(invoiceId, { connectionId, externalId: ref.externalId });
  }
  return sources;
}

export async function listAvailableOwnedInvoicePdfIds(organizationId: string | null | undefined, invoices: InvoicePdfIdentity[]) {
  const ids = new Set(invoices.filter(invoice => invoice.pdfUrl).map(invoice => invoice.id));
  if (!organizationId) return ids;
  try {
    const sources = await listOwnedInvoicePdfSources(organizationId, invoices.filter(invoice => !invoice.pdfUrl));
    for (const id of sources.keys()) ids.add(id);
  } catch {
    // Existing links remain usable and the file endpoint can retry later.
  }
  return ids;
}

export async function loadOwnedInvoicePdf(
  organizationId: string,
  invoice: Awaited<ReturnType<typeof listOwnedInvoiceFiles>>[number],
  maxBytes = INVOICE_ARCHIVE_MAX_BYTES,
) {
  try {
    const sources = await listOwnedInvoicePdfSources(organizationId, [invoice]);
    const source = sources.get(invoice.id);
    if (source) {
      const { provider } = await getProviderForConnection(source.connectionId, organizationId);
      const pdf = await provider.fetchInvoicePdf(source.externalId);
      if (pdf) {
        if (pdf.length > maxBytes) throw new InvoiceFileUnavailable(invoice.invoiceNumber, "too_large");
        if (pdf.length < 8 || pdf.subarray(0, 5).toString("ascii") !== "%PDF-") {
          throw new Error("invalid_provider_pdf");
        }
        return pdf;
      }
    }
    if (!invoice.pdfUrl) throw new InvoiceFileUnavailable(invoice.invoiceNumber, "missing");
    return await downloadInvoicePdf(invoice.pdfUrl, maxBytes);
  } catch (error) {
    if (error instanceof InvoiceFileUnavailable) throw error;
    throw new InvoiceFileUnavailable(invoice.invoiceNumber, error instanceof Error && error.message === "invoice_pdf_too_large" ? "too_large" : "unavailable");
  }
}
