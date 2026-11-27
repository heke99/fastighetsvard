import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { formatInvoiceAmount, invoiceBalance, unpaidInvoiceTotals } from "@/lib/invoice-money";
import { InvoiceStatusBadge } from "@/components/StatusBadges";
import { listMyInvoices, UNPAID_INVOICE_STATUSES } from "@/lib/repositories/portal-records";

export const metadata = { title: "Mina fakturor" };

export default async function MyInvoicesPage() {
  const user = await getCurrentUser();
  if (!user?.personId) redirect("/logga-in");

  const invoices = await listMyInvoices(user.personId, 50);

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
          Inga fakturor att visa ännu.
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <caption className="sr-only">Dina fakturor</caption>
            <thead>
              <tr className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
                <th scope="col" className="px-4 py-3">Fakturanr</th>
                <th scope="col" className="px-4 py-3">Förfallodatum</th>
                <th scope="col" className="px-4 py-3">Period</th>
                <th scope="col" className="px-4 py-3 text-right">Belopp</th>
                <th scope="col" className="px-4 py-3 text-right">Återstår</th>
                <th scope="col" className="px-4 py-3">Status</th>
                <th scope="col" className="px-4 py-3"><span className="sr-only">Åtgärder</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {invoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-stone-50">
                  <td className="px-4 py-3 font-medium text-stone-900">
                    {inv.invoiceNumber}
                    {inv.isCreditNote && <span className="badge ml-2 bg-stone-100 text-stone-600">Kredit</span>}
                  </td>
                  <td className="px-4 py-3">{new Date(inv.dueDate).toLocaleDateString("sv-SE")}</td>
                  <td className="px-4 py-3 text-stone-500">
                    {inv.periodStart && inv.periodEnd
                      ? `${new Date(inv.periodStart).toLocaleDateString("sv-SE")} – ${new Date(inv.periodEnd).toLocaleDateString("sv-SE")}`
                      : "–"}
                  </td>
                  <td className="px-4 py-3 text-right">{formatInvoiceAmount(inv.totalAmount, inv.currency)}</td>
                  <td className="px-4 py-3 text-right font-medium">
                    {formatInvoiceAmount(invoiceBalance(inv.totalAmount, inv.paidAmount), inv.currency)}
                  </td>
                  <td className="px-4 py-3"><InvoiceStatusBadge status={inv.status} /></td>
                  <td className="px-4 py-3 text-right">
                    <Link href={`/mina-sidor/fakturor/${inv.id}`} className="font-medium text-brand-700 hover:underline">
                      Visa
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
