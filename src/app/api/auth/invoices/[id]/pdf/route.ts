import { getCurrentUser } from "@/lib/auth";
import { InvoiceFileUnavailable, listOwnedInvoiceFiles, loadOwnedInvoicePdf } from "@/lib/repositories/invoice-files";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const error = (message: string, status: number) => Response.json({ error: { message } }, { status, headers });

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user?.organizationId || !user.personId) return error("Logga in igen för att hämta fakturan.", 401);
  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return error("Fakturan saknas.", 404);
  try {
    const [invoice] = await listOwnedInvoiceFiles(user.organizationId, user.personId, [id]);
    if (!invoice) return error("Fakturan saknas.", 404);
    const pdf = await loadOwnedInvoicePdf(user.organizationId, invoice);
    const filename = invoice.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60) || "faktura";
    return new Response(new Uint8Array(pdf), { headers: {
      ...headers, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${filename}.pdf"`,
    } });
  } catch (cause) {
    if (cause instanceof InvoiceFileUnavailable) {
      return error(cause.missing
        ? `Faktura ${cause.invoiceNumber} saknar PDF.`
        : `PDF för faktura ${cause.invoiceNumber} kunde inte hämtas. Försök igen.`, cause.missing ? 404 : 502);
    }
    return error("Fakturan kunde inte hämtas. Försök igen.", 503);
  }
}
