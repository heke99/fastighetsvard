import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { InvoiceFileUnavailable, listOwnedInvoiceFiles, loadOwnedInvoicePdf } from "@/lib/repositories/invoice-files";
import { createInvoiceArchive, INVOICE_DOWNLOAD_LIMIT } from "@/lib/invoice-download";

export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const error = (message: string, status: number) => Response.json({ error: { message } }, { status, headers });

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user?.personId || !user.organizationId) return error("Logga in igen för att ladda ner dina fakturor.", 401);
  const parsed = z.object({ ids: z.array(z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/)).min(1).max(INVOICE_DOWNLOAD_LIMIT) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success || new Set(parsed.data.ids).size !== parsed.data.ids.length) return error("Välj mellan 1 och 10 olika fakturor med PDF.", 422);
  let invoices: Awaited<ReturnType<typeof listOwnedInvoiceFiles>>;
  try {
    invoices = await listOwnedInvoiceFiles(user.organizationId, user.personId, parsed.data.ids);
  } catch {
    return error("Fakturorna kunde inte hämtas. Försök igen.", 503);
  }
  if (invoices.length !== parsed.data.ids.length) return error("En vald faktura saknas. Ladda om listan och välj igen.", 404);
  try {
    const byId = new Map(invoices.map(invoice => [invoice.id, invoice]));
    const archive = await createInvoiceArchive(parsed.data.ids.map(id => byId.get(id)!),
      (_, invoice) => loadOwnedInvoicePdf(user.organizationId!, invoice));
    return new Response(new Uint8Array(archive), { headers: { ...headers, "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="fakturor.zip"' } });
  } catch (cause) {
    if (cause instanceof InvoiceFileUnavailable) {
      if (cause.reason === "too_large") return error(`PDF för faktura ${cause.invoiceNumber} är för stor för ZIP. Hämta fakturan enskilt.`, 413);
      return error(cause.reason === "missing"
        ? `Faktura ${cause.invoiceNumber} saknar PDF.`
        : `PDF för faktura ${cause.invoiceNumber} kunde inte hämtas. Inget ofullständigt paket har skapats. Försök igen.`, cause.reason === "missing" ? 404 : 502);
    }
    return error(cause instanceof Error && cause.message === "invoice_archive_too_large"
      ? "De valda PDF-filerna är för stora för en gemensam hämtning. Välj färre fakturor eller hämta dem en i taget."
      : "En PDF kunde inte hämtas. Inget ofullständigt paket har skapats. Försök igen eller öppna fakturans egen PDF-länk.", 502);
  }
}
