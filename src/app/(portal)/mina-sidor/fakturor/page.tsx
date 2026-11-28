import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { formatInvoiceAmount, invoiceBalance, unpaidInvoiceTotals } from "@/lib/invoice-money";
import { InvoiceStatusBadge } from "@/components/StatusBadges";
import { AdminPagination, parseAdminPage } from "@/components/admin/AdminPagination";
import { listMyInvoiceHistoryPage, UNPAID_INVOICE_STATUSES } from "@/lib/repositories/portal-records";

export const metadata = { title: "Mina fakturor" };

export default async function MyInvoicesPage({ searchParams }: { searchParams: Promise<{ sida?: string | string[] }> }) {
  const user = await getCurrentUser();
  if (!user?.personId) redirect("/logga-in");

  const page = parseAdminPage((await searchParams).sida);
  const { items: invoices, total } = await listMyInvoiceHistoryPage(user.personId, page);

  const unpaid = invoices.filter((i) =>
    UNPAID_INVOICE_STATUSES.includes(i.status)
  );

  const unpaidAmounts = unpaid.map(({ currency, totalAmount, paidAmount }) => ({
    currency,
    totalAmount,
    paidAmount,
  }));
  const subtotals = Array.from(unpaidInvoiceTotals(unpaidAmounts), ([currency, amount]) =>
    formatInvoiceAmount(amount, currency)
  );

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-stone-900">Mina fakturor</h1>
        <p className="mt-1 text-stone-500">
          Här visas fakturor som finns tillgängliga för ditt konto. Kontakta oss om
          något inte stämmer.
        </p>
      </header>

      {unpaid.length > 0 && (
        <div className="card border-l-4 border-l-accent-500 p-4 text-sm">
          <p className="font-semibold text-stone-900">
            Obetalt bland fakturorna som visas ({unpaid.length}): {subtotals.join(" · ")}.
          </p>
        </div>
      )}

      {invoices.length === 0 ? (
        <div className="card p-10 text-center text-stone-500">
          {total ? "Inga fakturor på denna sida." : "Inga fakturor att visa ännu."}
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table role="table" className="admin-responsive-table w-full min-w-[640px] text-sm">
            <caption className="sr-only">Dina fakturor</caption>
            <thead role="rowgroup">
              <tr role="row" className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
                <th role="columnheader" scope="col" className="px-4 py-3">Fakturanr</th>
                <th role="columnheader" scope="col" className="px-4 py-3">Förfallodatum</th>
                <th role="columnheader" scope="col" className="px-4 py-3">Period</th>
                <th role="columnheader" scope="col" className="px-4 py-3 text-right">Belopp</th>
                <th role="columnheader" scope="col" className="px-4 py-3 text-right">Återstår</th>
                <th role="columnheader" scope="col" className="px-4 py-3">Status</th>
                <th role="columnheader" scope="col" className="px-4 py-3"><span className="sr-only">Åtgärder</span></th>
              </tr>
            </thead>
            <tbody role="rowgroup" className="divide-y divide-stone-100">
              {invoices.map((inv) => (
                <tr role="row" key={inv.id} className="hover:bg-stone-50">
                  <td role="cell" data-label="Fakturanr" className="px-4 py-3 font-medium text-stone-900">
                    {inv.invoiceNumber}
                    {inv.isCreditNote && <span className="badge ml-2 bg-stone-100 text-stone-600">Kredit</span>}
                  </td>
                  <td role="cell" data-label="Förfallodatum" className="px-4 py-3">{new Date(inv.dueDate).toLocaleDateString("sv-SE")}</td>
                  <td role="cell" data-label="Period" className="px-4 py-3 text-stone-500">
                    {inv.periodStart && inv.periodEnd
                      ? `${new Date(inv.periodStart).toLocaleDateString("sv-SE")} – ${new Date(inv.periodEnd).toLocaleDateString("sv-SE")}`
                      : "–"}
                  </td>
                  <td role="cell" data-label="Belopp" className="px-4 py-3 text-right">{formatInvoiceAmount(inv.totalAmount, inv.currency)}</td>
                  <td role="cell" data-label="Återstår" className="px-4 py-3 text-right font-medium">
                    {formatInvoiceAmount(invoiceBalance(inv.totalAmount, inv.paidAmount), inv.currency)}
                  </td>
                  <td role="cell" data-label="Status" className="px-4 py-3"><InvoiceStatusBadge status={inv.status} /></td>
                  <td role="cell" className="px-4 py-3 text-right">
                    <Link href={`/mina-sidor/fakturor/${inv.id}`} className="btn-secondary min-h-11">
                      Visa faktura
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <AdminPagination page={page} total={total} />
    </div>
  );
}
