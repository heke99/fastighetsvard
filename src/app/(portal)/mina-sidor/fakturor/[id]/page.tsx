import { invoiceQuery, parsePortalInvoiceFilters } from "@/lib/portal-invoice-filters";
import { parseAdminPage } from "@/components/admin/AdminPagination";
import Link from "next/link";
import { CopyValue } from "@/components/ui/CopyValue";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { formatInvoiceAmount, payableInvoice, invoiceBalance } from "@/lib/invoice-money";
import { InvoiceStatusBadge } from "@/components/StatusBadges";
import { getMyInvoice, UNPAID_INVOICE_STATUSES } from "@/lib/repositories/portal-records";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { utcTimestampForClient } from "@/lib/utc-timestamp";

import { listAvailableOwnedInvoicePdfIds } from "@/lib/repositories/invoice-files";

export const metadata = { title: "Faktura" };

export default async function InvoiceDetailPage({
  params, searchParams,
}: {
  searchParams?: Promise<{ status?: string; ar?: string; manad?: string; sida?: string | string[] }>;
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.personId) redirect("/logga-in");
  const { id } = await params;

  const paramsList = await searchParams;
  const selection = new URLSearchParams(invoiceQuery(parsePortalInvoiceFilters(paramsList ?? {}), parseAdminPage(paramsList?.sida))).toString();
  const invoice = await getMyInvoice(user.personId, id);
  if (!invoice) notFound();

  const hasPdf = (await listAvailableOwnedInvoicePdfIds(user.organizationId, [
    { id, pdfUrl: invoice.pdfUrl, isCreditNote: invoice.isCreditNote },
  ])).has(id);
  const remaining = invoiceBalance(invoice.totalAmount, invoice.paidAmount);
  const canPay = payableInvoice(invoice.status, invoice.isCreditNote, remaining, UNPAID_INVOICE_STATUSES);
  const paymentUpdatedAt = [
    ...invoice.paymentAllocations.flatMap((allocation: { createdAt: string; correctedAt?: string | null }) => [
      allocation.createdAt, allocation.correctedAt,
    ]),
  ].map(utcTimestampForClient).filter(Boolean).sort().at(-1);
  const statusUpdatedAt = [
    ...invoice.statusHistory.map((event: { createdAt: string }) => event.createdAt),
  ].map(utcTimestampForClient).filter(Boolean).sort().at(-1);

  return (
    <div className="space-y-6">
      <nav aria-label="Brödsmulor" className="text-sm text-stone-500">
        <Link href={`/mina-sidor/fakturor?${selection}`} className="hover:text-brand-700">← Mina fakturor</Link>
      </nav>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">
            {invoice.isCreditNote ? "Kreditfaktura" : "Faktura"} {invoice.invoiceNumber}
          </h1>
          {invoice.contract && (
            <p className="mt-1 text-stone-500">
              Avtal {invoice.contract.contractNumber} · {invoice.contract.unit.address}
            </p>
          )}
        </div>
        <InvoiceStatusBadge status={invoice.status} credit={invoice.isCreditNote} payable={canPay} remaining={remaining} />
      </header>
      {invoice.isCreditNote && invoice.creditsInvoiceId && <p className="card p-4 text-sm">Kreditfakturan avser <Link href={`/mina-sidor/fakturor/${encodeURIComponent(invoice.creditsInvoiceId)}?${selection}`} className="text-brand-700 underline">ursprungsfakturan</Link>.</p>}

      <section aria-labelledby="betalning" className="card p-5">
        <h2 id="betalning" className="font-semibold text-stone-900">Betalningsinformation</h2>
        <dl className="mt-3 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
          <div className="flex justify-between border-b border-stone-100 py-1.5">
            <dt className="text-stone-500">Fakturadatum</dt>
            <dd className="font-medium">{new Date(invoice.invoiceDate).toLocaleDateString("sv-SE")}</dd>
          </div>
          <div className="flex justify-between border-b border-stone-100 py-1.5">
            <dt className="text-stone-500">{canPay ? "Förfallodatum" : "Ursprungligt förfallodatum"}</dt>
            <dd className="font-medium">{new Date(invoice.dueDate).toLocaleDateString("sv-SE")}</dd>
          </div>
          {invoice.periodStart && invoice.periodEnd && (
            <div className="flex justify-between border-b border-stone-100 py-1.5">
              <dt className="text-stone-500">Period</dt>
              <dd className="font-medium">
                {new Date(invoice.periodStart).toLocaleDateString("sv-SE")} –{" "}
                {new Date(invoice.periodEnd).toLocaleDateString("sv-SE")}
              </dd>
            </div>
          )}
          <div className="flex justify-between border-b border-stone-100 py-1.5">
            <dt className="text-stone-500">{invoice.isCreditNote ? "Kreditbelopp" : "Belopp"}</dt>
            <dd className="font-medium">{formatInvoiceAmount(invoice.totalAmount, invoice.currency)}</dd>
          </div>
          <div className="flex justify-between border-b border-stone-100 py-1.5">
            <dt className="text-stone-500">Varav moms</dt>
            <dd className="font-medium">{formatInvoiceAmount(invoice.vatAmount, invoice.currency)}</dd>
          </div>
          <div className="flex justify-between border-b border-stone-100 py-1.5">
            <dt className="text-stone-500">Betalt</dt>
            <dd className="font-medium">{formatInvoiceAmount(invoice.paidAmount, invoice.currency)}</dd>
          </div>
          {canPay && <div className="flex justify-between border-b border-stone-100 py-1.5">
            <dt className="text-stone-500">Återstående</dt>
            <dd className={`flex min-w-0 flex-wrap items-center justify-end gap-2 font-bold ${remaining > 0 ? "text-red-700" : "text-brand-700"}`}>
              <span>{formatInvoiceAmount(remaining, invoice.currency)}</span>
              {canPay && <CopyValue value={remaining.toLocaleString("sv-SE", { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 })} label={`Återstående belopp i ${invoice.currency}`} />}
            </dd>
          </div>}
          {canPay && invoice.ocr && (
            <div className="flex justify-between border-b border-stone-100 py-1.5">
              <dt className="text-stone-500">OCR-nummer</dt>
              <dd className="flex min-w-0 flex-wrap items-center justify-end gap-2 font-mono font-medium"><span className="break-all">{invoice.ocr}</span>{canPay && <CopyValue value={invoice.ocr} label="OCR-nummer" />}</dd>
            </div>
          )}
          {canPay && invoice.bankgiro && (
            <div className="flex justify-between border-b border-stone-100 py-1.5">
              <dt className="text-stone-500">Bankgiro</dt>
              <dd className="flex min-w-0 flex-wrap items-center justify-end gap-2 font-mono font-medium"><span className="break-all">{invoice.bankgiro}</span>{canPay && <CopyValue value={invoice.bankgiro} label="Bankgiro" />}</dd>
            </div>
          )}
          {invoice.reference && (
            <div className="flex justify-between border-b border-stone-100 py-1.5">
              <dt className="text-stone-500">Referens</dt>
              <dd className="font-medium">{invoice.reference}</dd>
            </div>
          )}
        </dl>
        {(invoice.isCreditNote || ["CANCELLED", "CREDITED"].includes(invoice.status)) && <p className="mt-3 font-medium">Ska inte betalas.</p>}
        {statusUpdatedAt && <p className="mt-3 text-sm text-stone-600">Senaste statusändring: {formatViewingDateTime(statusUpdatedAt)}.</p>}
        {paymentUpdatedAt ? <p className="mt-3 text-sm text-stone-600">Senaste betalningsuppgift: {formatViewingDateTime(paymentUpdatedAt)}.</p>
          : invoice.updatedAt && <p className="mt-3 text-sm text-stone-600">Fakturauppgifterna uppdaterades {formatViewingDateTime(invoice.updatedAt)}. Ingen separat uppgift om betalning har registrerats.</p>}
        {hasPdf && (
          <a href={`/api/auth/invoices/${encodeURIComponent(id)}/pdf`} className="btn-secondary mt-4" download>
            Ladda ner PDF
          </a>
        )}
        {!hasPdf && <p className="mt-4 text-sm text-stone-600">Ingen PDF finns tillgänglig för denna faktura. Betalningsuppgifterna visas ovan.</p>}
      </section>

      {invoice.lines.length > 0 && (
        <section aria-labelledby="rader" className="card overflow-x-auto p-5">
          <h2 id="rader" className="font-semibold text-stone-900">Fakturarader</h2>
          <table role="table" className="admin-responsive-table mt-3 w-full min-w-[480px] text-sm">
            <caption className="sr-only">Fakturarader för {invoice.invoiceNumber}</caption>
            <thead role="rowgroup">
              <tr role="row" className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
                <th scope="col" className="py-2 pr-4">Beskrivning</th>
                <th scope="col" className="py-2 pr-4 text-right">Antal</th>
                <th scope="col" className="py-2 pr-4 text-right">À-pris</th>
                <th scope="col" className="py-2 pr-4 text-right">Moms</th>
                <th scope="col" className="py-2 text-right">Belopp</th>
              </tr>
            </thead>
            <tbody role="rowgroup" className="divide-y divide-stone-100">
              {invoice.lines.map((line) => (
                <tr role="row" key={line.id}>
                  <td role="cell" data-label="Beskrivning" className="py-2.5 pr-4">{line.description}</td>
                  <td role="cell" data-label="Antal" className="py-2.5 pr-4 text-right">{Number(line.quantity)}</td>
                  <td role="cell" data-label="À-pris" className="py-2.5 pr-4 text-right">{formatInvoiceAmount(line.unitPrice, invoice.currency)}</td>
                  <td role="cell" data-label="Moms" className="py-2.5 pr-4 text-right">{Number(line.vatRate)} %</td>
                  <td role="cell" data-label="Belopp" className="py-2.5 text-right font-medium">{formatInvoiceAmount(line.amount, invoice.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {invoice.paymentAllocations.length > 0 && (
        <section aria-labelledby="betalningar" className="card p-5">
          <h2 id="betalningar" className="font-semibold text-stone-900">Betalningshistorik</h2>
          <ul className="mt-3 divide-y divide-stone-100 text-sm">
            {invoice.paymentAllocations.map((a) => (
              <li key={a.id} className="flex items-center justify-between py-2.5">
                <div className="text-stone-600">
                  <p>{new Date(a.payment.paidAt).toLocaleDateString("sv-SE")}{a.payment.method ? ` · ${a.payment.method}` : ""}</p>
                  {a.correctedAt && <p className="text-xs">Korrigeringen registrerades {formatViewingDateTime(a.correctedAt)}.</p>}
                </div>
                <span className="font-medium text-brand-700">{formatInvoiceAmount(a.amount, a.payment.currency)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {invoice.creditNotes.length > 0 && (
        <section aria-labelledby="krediter" className="card p-5">
          <h2 id="krediter" className="font-semibold text-stone-900">Kreditfakturor</h2>
          <ul className="mt-3 divide-y divide-stone-100 text-sm">
            {invoice.creditNotes.map((cn) => (
              <li key={cn.id} className="flex items-center justify-between py-2.5">
                <Link href={`/mina-sidor/fakturor/${cn.id}?${selection}`} className="inline-flex min-h-11 min-w-11 items-center font-medium text-brand-700 hover:underline">
                  {cn.invoiceNumber}
                </Link>
                <span>{formatInvoiceAmount(cn.totalAmount, cn.currency)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
