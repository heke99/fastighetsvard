import { QueryForm } from "@/components/QueryForm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { formatInvoiceAmount, payableInvoice, invoiceBalance, unpaidInvoiceTotals } from "@/lib/invoice-money";
import { InvoiceStatusBadge } from "@/components/StatusBadges";
import { AdminPagination, parseAdminPage } from "@/components/admin/AdminPagination";
import { invoiceQuery, parsePortalInvoiceFilters } from "@/lib/portal-invoice-filters";
import { InvoiceBulkDownload } from "./InvoiceBulkDownload";
import styles from "./InvoiceTable.module.css";
import { listMyInvoiceHistoryPage, UNPAID_INVOICE_STATUSES } from "@/lib/repositories/portal-records";

import { listAvailableOwnedInvoicePdfIds } from "@/lib/repositories/invoice-files";

export const metadata = { title: "Mina fakturor" };

export default async function MyInvoicesPage({ searchParams }: { searchParams: Promise<{ sida?: string | string[]; status?: string; ar?: string; manad?: string }> }) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.personId) redirect("/logga-in");

  const params = await searchParams;
  const page = parseAdminPage(params.sida);
  const filters = parsePortalInvoiceFilters(params);
  const query = invoiceQuery(filters);
  const selection = new URLSearchParams(invoiceQuery(filters, page)).toString();
  const { items: invoices, total } = await listMyInvoiceHistoryPage(user.personId, page, filters);

  const availablePdfs = await listAvailableOwnedInvoicePdfIds(user.organizationId,
    invoices.map(({ id, pdfUrl, isCreditNote }) => ({ id, pdfUrl, isCreditNote })));

  const unpaid = invoices.filter((i) =>
    payableInvoice(i.status, i.isCreditNote, invoiceBalance(i.totalAmount, i.paidAmount), UNPAID_INVOICE_STATUSES)
  );

  const unpaidAmounts = unpaid.map(({ currency, totalAmount, paidAmount }) => ({
    currency,
    totalAmount,
    paidAmount,
  }));
  let subtotals: string[] | null = null;
  try {
    subtotals = Array.from(unpaidInvoiceTotals(unpaidAmounts), ([currency, amount]) =>
      formatInvoiceAmount(amount, currency)
    );
  } catch {
    // A corrupt amount must not prevent access to the individual invoices,
    // or produce a misleading partial amount.
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-stone-900">Mina fakturor</h1>
        <p className="mt-1 text-stone-500">
          Här visas fakturor som finns tillgängliga för ditt konto. Kontakta oss om
          något inte stämmer.
        </p>
      </header>

      <nav className="flex flex-wrap gap-2" aria-label="Fakturastatus">{[["all", "Alla fakturor"], ["unpaid", "Obetalda"], ["paid", "Betalda"]].map(([value, label]) => <Link key={value} href={`?${new URLSearchParams({ ...query, status: value })}`} className={filters.status === value ? "btn-primary" : "btn-secondary"} aria-current={filters.status === value ? "page" : undefined}>{label}</Link>)}</nav>
      <QueryForm key={JSON.stringify(params)} className="card flex flex-wrap items-end gap-3 p-4">
        <input type="hidden" name="status" value={filters.status} />
        <div className="w-full min-w-0 sm:w-auto"><label htmlFor="invoice-year" className="label">Fakturaår</label><input id="invoice-year" name="ar" type="number" min="1900" max="9998" step="1" defaultValue={filters.year} placeholder="Alla år" className="input" /></div>
        <div className="w-full min-w-0 sm:w-auto"><label htmlFor="invoice-month" className="label">Fakturamånad</label><select id="invoice-month" name="manad" defaultValue={filters.month} className="input" aria-describedby="invoice-date-help"><option value="">Hela året</option>{Array.from({ length: 12 }, (_, index) => <option key={index} value={String(index + 1).padStart(2, "0")}>{new Intl.DateTimeFormat("sv-SE", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2000, index, 1)))}</option>)}</select></div>
        <button type="submit" className="btn-secondary">Visa period</button>
        {filters.year && <Link href={`?status=${filters.status}`} className="btn-secondary">Alla år</Link>}
        <p id="invoice-date-help" className="w-full text-sm text-stone-600">Vi visar fakturor utifrån fakturadatumet. Välj även år om du vill se fakturor för en viss månad.</p>
      </QueryForm>

      {unpaid.length > 0 && (
        <div className="card border-l-4 border-l-accent-500 p-4 text-sm">
          <p className="font-semibold text-stone-900">
            {subtotals ? `Obetalt bland fakturorna som visas (${unpaid.length}): ${subtotals.join(" · ")}.`
              : "Beloppen för de obetalda fakturorna kunde inte summeras säkert. Kontrollera de enskilda fakturorna eller kontakta uthyraren."}
          </p>
        </div>
      )}

      {invoices.length === 0 ? (
        <div className="card p-10 text-center text-stone-500">
          {total ? "Inga fakturor på denna sida." : filters.status !== "all" || filters.year ? "Inga fakturor matchar detta urval." : "Inga fakturor att visa ännu."}
        </div>
      ) : (
        <InvoiceBulkDownload key={JSON.stringify([selection, [...availablePdfs].sort()])}><div className={`card overflow-x-auto ${styles.frame}`}>
          <table role="table" className={`admin-responsive-table w-full min-w-[640px] text-sm ${styles.table}`}>
            <caption className="sr-only">Dina fakturor</caption>
            <thead role="rowgroup">
              <tr role="row" className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
                <th role="columnheader" scope="col" className="px-4 py-3">Välj PDF</th>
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
              {invoices.map((inv) => {
                const remaining = invoiceBalance(inv.totalAmount, inv.paidAmount);
                const canPay = payableInvoice(inv.status, inv.isCreditNote, remaining, UNPAID_INVOICE_STATUSES);
                return (
                <tr role="row" key={inv.id} className="hover:bg-stone-50">
                  <td role="cell" data-label="Välj PDF" className="px-4 py-3">{availablePdfs.has(inv.id) ? <label className="inline-flex min-h-11 w-11 items-center justify-center"><input type="checkbox" name="invoiceId" value={inv.id} className="h-5 w-5" aria-label={`Välj faktura ${inv.invoiceNumber}`} aria-describedby="bulk-invoice-help" /></label> : <span className="text-xs text-stone-600">PDF saknas</span>}</td>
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
                    {canPay ? formatInvoiceAmount(remaining, inv.currency) : "–"}
                  </td>
                  <td role="cell" data-label="Status" className="px-4 py-3"><InvoiceStatusBadge status={inv.status} credit={inv.isCreditNote} payable={canPay} remaining={remaining} /></td>
                  <td role="cell" className="px-4 py-3 text-right">
                    <Link href={`/mina-sidor/fakturor/${inv.id}?${selection}`} className="btn-secondary min-h-11">
                      Visa faktura
                    </Link>
                  </td>
                </tr>
              ); })}
            </tbody>
          </table>
        </div></InvoiceBulkDownload>
      )}
      <AdminPagination page={page} total={total} query={query} />
    </div>
  );
}
