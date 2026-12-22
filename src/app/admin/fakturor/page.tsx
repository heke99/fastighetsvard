import { QueryForm } from "@/components/QueryForm";
import {AdminPagination,parseAdminPage,parseAdminPageSize} from "@/components/admin/AdminPagination";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { InvoiceStatusBadge, invoiceStatusText } from "@/components/StatusBadges";
import { formatInvoiceAmount } from "@/lib/invoice-money";
import { listAdminInvoices, canFilterAdminPerson } from "@/lib/repositories/admin-records";

export const metadata = { title: "Admin – Fakturor" };

export default async function AdminInvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ sidstorlek?: string | string[]; status?: string; sida?: string|string[]; person?: string|string[]; faktura?: string|string[] }>;
}) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId || !hasPermission(user.permissions, "invoices", "read")) {
    redirect("/admin");
  }
  const {status,sida,person,faktura}=await searchParams;
  const detailId = typeof faktura === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(faktura) ? faktura : undefined;
  if (faktura && !detailId) notFound();
  const personId = typeof person === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(person) ? person : undefined;
  if (person && (!personId || !await canFilterAdminPerson(user.organizationId, personId))) notFound();
  const pageSize = parseAdminPageSize((await searchParams).sidstorlek);
  const page=parseAdminPage(sida, pageSize);

  const {items:invoices,total} = await listAdminInvoices(user.organizationId, detailId ? undefined : status, detailId ? 1 : page, personId, detailId, pageSize);
  if (detailId && invoices.length === 0) notFound();

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">Fakturor</h1>
          <p className="mt-1 text-sm text-stone-500">
            Här visas registrerade fakturor från ekonomisystemet. Automatisk synk kräver en verifierad integration. Status ändras i källsystemet eller via granskningskön.
          </p>
        </div>
        <QueryForm key={JSON.stringify([status, personId, detailId, pageSize, page])} className="flex flex-wrap items-center gap-2"><input type="hidden" name="sidstorlek" value={pageSize} />
          {personId && <input type="hidden" name="person" value={personId} />}
          <label htmlFor="status" className="text-sm text-stone-600">Status:</label>
          <select id="status" name="status" defaultValue={status ?? ""} className="input w-auto py-1.5">
            <option value="">Alla</option>
            <option value="overdue_group">Alla förfallna</option>
            {["DRAFT", "SENT", "PARTIALLY_PAID", "PAID", "OVERDUE", "REMINDED", "COLLECTION", "CREDITED", "CANCELLED", "DISPUTED"].map((s) => (
              <option key={s} value={s}>{invoiceStatusText(s)}</option>
            ))}
          </select>
          <button type="submit" className="btn-secondary py-1.5">Filtrera</button>
        </QueryForm>
      </header>

      {detailId && <p><Link href="/admin/fakturor" className="btn-secondary">Visa alla fakturor</Link></p>}
      {personId && <div className="card p-3 flex flex-wrap gap-3 items-center"><p className="text-sm">Här visas fakturorna för den person du har valt.</p><Link className="btn-secondary" href="/admin/fakturor">Visa alla</Link></div>}
      <div className="card overflow-x-auto">
        <table role="table" className="admin-responsive-table w-full min-w-[900px] text-sm">
          <caption className="sr-only">Fakturor</caption>
          <thead role="rowgroup">
            <tr role="row" className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
              <th role="columnheader" scope="col" className="px-4 py-3">Fakturanr</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Kund</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Avtal</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Förfaller</th>
              <th role="columnheader" scope="col" className="px-4 py-3 text-right">Belopp</th>
              <th role="columnheader" scope="col" className="px-4 py-3 text-right">Betalt</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Status</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Extern källa</th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="divide-y divide-stone-100">
            {invoices.length === 0 && (
              <tr role="row"><td role="cell" colSpan={8} className="px-4 py-8 text-center text-stone-500">Inga fakturor.</td></tr>
            )}
            {invoices.map((inv) => (
              <tr role="row" id={`faktura-${inv.id}`} key={inv.id} className="hover:bg-stone-50">
                <td role="cell" data-label="Fakturanr" className="px-4 py-3 font-medium text-stone-900">
                  {inv.invoiceNumber}
                  {inv.isCreditNote && <span className="badge ml-1.5 bg-stone-100 text-stone-600">Kredit</span>}
                </td>
                <td role="cell" data-label="Kund" className="px-4 py-3">{inv.person ? `${inv.person.firstName} ${inv.person.lastName}` : "Kunduppgift saknas"}</td>
                <td role="cell" data-label="Avtal" className="px-4 py-3">{inv.contract?.contractNumber ?? "–"}</td>
                <td role="cell" data-label="Förfaller" className="px-4 py-3">{new Date(inv.dueDate).toLocaleDateString("sv-SE")}</td>
                <td role="cell" data-label="Belopp" className="px-4 py-3 text-right">{formatInvoiceAmount(inv.totalAmount,inv.currency)}</td>
                <td role="cell" data-label="Betalt" className="px-4 py-3 text-right">{formatInvoiceAmount(inv.paidAmount,inv.currency)}</td>
                <td role="cell" data-label="Status" className="px-4 py-3"><InvoiceStatusBadge status={inv.status} /></td>
                <td role="cell" data-label="Extern källa" className="px-4 py-3 text-xs text-stone-500">
                  {inv.externalReferences.map((r) => `${r.externalSystem}:${r.externalId}`).join(", ") || "Intern"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <AdminPagination pageSize={pageSize} page={detailId ? 1 : page} total={total} query={{ ...(detailId ? { faktura: detailId } : {}), ...(status ? { status } : {}), ...(personId ? { person: personId } : {}) }} />
    </div>
  );
}
