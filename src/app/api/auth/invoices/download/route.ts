import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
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
  try {
    const client = await createServerSupabaseClient();
    const { data, error: readError } = await client.from("Invoice").select("id,invoiceNumber,pdfUrl")
      .eq("organizationId", user.organizationId).eq("personId", user.personId).in("id", parsed.data.ids);
    if (readError) return error("Fakturorna kunde inte hämtas. Försök igen.", 503);
    const invoices = (data ?? []) as { id: string; invoiceNumber: string; pdfUrl: string | null }[];
    if (invoices.length !== parsed.data.ids.length || invoices.some(invoice => !invoice.pdfUrl)) return error("En vald faktura saknas eller har ingen PDF. Ladda om listan och välj igen.", 404);
    const byId = new Map(invoices.map(invoice => [invoice.id, invoice]));
    const archive = await createInvoiceArchive(parsed.data.ids.map(id => ({ invoiceNumber: byId.get(id)!.invoiceNumber, pdfUrl: byId.get(id)!.pdfUrl! })));
    return new Response(new Uint8Array(archive), { headers: { ...headers, "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="fakturor.zip"' } });
  } catch (cause) {
    return error(cause instanceof Error && cause.message === "invoice_archive_too_large"
      ? "De valda PDF-filerna är för stora för en gemensam hämtning. Välj färre fakturor eller hämta dem en i taget."
      : "En PDF kunde inte hämtas. Inget ofullständigt paket har skapats. Försök igen eller öppna fakturans egen PDF-länk.", 502);
  }
}
