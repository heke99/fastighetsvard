import { INVOICE_SINGLE_MAX_BYTES } from "@/lib/invoice-download";
import { getCurrentUser } from "@/lib/auth";
import { InvoiceFileUnavailable, listOwnedInvoiceFiles, loadOwnedInvoicePdf } from "@/lib/repositories/invoice-files";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const error = (message: string, status: number) => Response.json({ error: { message } }, { status, headers });

function streamPdf(pdf: Buffer) {
  let offset = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset === pdf.length) {
        controller.close();
        return;
      }
      const end = Math.min(offset + 64 * 1024, pdf.length);
      controller.enqueue(pdf.subarray(offset, end));
      offset = end;
    },
  });
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user?.organizationId || !user.personId) return error("Logga in igen för att hämta fakturan.", 401);
  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return error("Fakturan saknas.", 404);
  try {
    const [invoice] = await listOwnedInvoiceFiles(user.organizationId, user.personId, [id]);
    if (!invoice) return error("Fakturan saknas.", 404);
    const pdf = await loadOwnedInvoicePdf(user.organizationId, invoice, INVOICE_SINGLE_MAX_BYTES);
    const filename = invoice.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60) || "faktura";
    return new Response(streamPdf(pdf), { headers: {
      ...headers, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${filename}.pdf"`,
    } });
  } catch (cause) {
    if (cause instanceof InvoiceFileUnavailable) {
      if (cause.reason === "too_large") return error(`PDF för faktura ${cause.invoiceNumber} överskrider gränsen på 50 MiB.`, 413);
      return error(cause.reason === "missing"
        ? `Faktura ${cause.invoiceNumber} saknar PDF.`
        : `PDF för faktura ${cause.invoiceNumber} kunde inte hämtas. Försök igen.`, cause.reason === "missing" ? 404 : 502);
    }
    return error("Fakturan kunde inte hämtas. Försök igen.", 503);
  }
}
