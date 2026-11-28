import Link from "next/link";
import { notFound } from "next/navigation";
import { ApplicationStatusBadge, ContractStatusBadge, InvoiceStatusBadge, MaintenanceStatusBadge } from "@/components/StatusBadges";
import { AdminPagination, parseAdminPage } from "@/components/admin/AdminPagination";
import { formatInvoiceAmount } from "@/lib/invoice-money";
import { getAdminPersonDetail } from "@/lib/repositories/admin-records";

export const metadata = { title: "Admin – Personkort" };

export default async function AdminPersonDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ sida?: string | string[] }> }) {
  const { id } = await params;
  const page = parseAdminPage((await searchParams).sida);
  const detail = await getAdminPersonDetail(id, page);
  if (!detail) notFound();
  const { person, history, contracts, invoices, maintenance } = detail;
  const personQuery = new URLSearchParams({ person: id }).toString();
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <Link href="/admin/hyresgaster" className="btn-secondary">Till hyresgäster och personer</Link>
        <h1 className="text-2xl font-bold text-stone-900">{person.firstName} {person.lastName}</h1>
        {person.protectedIdentity && <span className="badge bg-red-100 text-red-800">Skyddad identitet</span>}
        {person.email && <p className="break-words text-sm">{person.email}</p>}
        {person.phone && <p className="text-sm">{person.phone}</p>}
        {!person.protectedIdentity && <div className="flex flex-wrap gap-2">{person.email && <a className="btn-secondary" href={`mailto:${person.email}`}>Skicka e-post</a>}{person.phone && <a className="btn-secondary" href={`tel:${person.phone}`}>Ring</a>}</div>}
      </header>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {contracts && <Link href={`/admin/avtal?${personQuery}`} className="card p-4"><p className="text-sm text-stone-600">Avtal</p><p className="text-2xl font-bold">{contracts.total}</p></Link>}
        {invoices && <Link href={`/admin/fakturor?${personQuery}`} className="card p-4"><p className="text-sm text-stone-600">Fakturor</p><p className="text-2xl font-bold">{invoices.total}</p></Link>}
        {maintenance && <Link href={`/admin/felanmalan?status=all&${personQuery}`} className="card p-4"><p className="text-sm text-stone-600">Felanmälningar</p><p className="text-2xl font-bold">{maintenance.total}</p></Link>}
      </div>
      {contracts && <section className="card space-y-3 p-5"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Avtal och boendehistorik</h2><Link href={`/admin/avtal?${personQuery}`} className="btn-secondary">Alla avtal</Link></div>{contracts.items.length === 0 ? <p className="text-sm text-stone-600">Inga avtal.</p> : <ul className="divide-y">{contracts.items.map(contract => <li key={contract.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><div><Link className="font-medium text-brand-700 underline" href={`/admin/avtal?${personQuery}&avtal=${encodeURIComponent(contract.id)}`}>{contract.contractNumber}</Link><p className="text-stone-600">{new Date(contract.startDate).toLocaleDateString("sv-SE")}{contract.endDate ? ` – ${new Date(contract.endDate).toLocaleDateString("sv-SE")}` : ""}</p></div><ContractStatusBadge status={contract.status}/></li>)}</ul>}</section>}
      {invoices && <section className="card space-y-3 p-5"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Senaste fakturor</h2><Link href={`/admin/fakturor?${personQuery}`} className="btn-secondary">Alla fakturor</Link></div>{invoices.items.length === 0 ? <p className="text-sm text-stone-600">Inga fakturor.</p> : <ul className="divide-y">{invoices.items.map(invoice => <li key={invoice.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><div><Link className="font-medium text-brand-700 underline" href={`/admin/fakturor?${personQuery}&faktura=${encodeURIComponent(invoice.id)}`}>{invoice.invoiceNumber} · {formatInvoiceAmount(invoice.totalAmount, invoice.currency)}</Link><p className="text-stone-600">Förfaller {new Date(invoice.dueDate).toLocaleDateString("sv-SE")}</p></div><InvoiceStatusBadge status={invoice.status}/></li>)}</ul>}</section>}
      {maintenance && <section className="card space-y-3 p-5"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Senaste felanmälningar</h2><Link href={`/admin/felanmalan?status=all&${personQuery}`} className="btn-secondary">Alla felanmälningar</Link></div>{maintenance.items.length === 0 ? <p className="text-sm text-stone-600">Inga felanmälningar.</p> : <ul className="divide-y">{maintenance.items.map(request => <li key={request.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"><Link className="font-medium text-brand-700 underline" href={`/admin/felanmalan?status=all&${personQuery}&arende=${encodeURIComponent(request.id)}`}>#{request.requestNumber} · {request.title}</Link><MaintenanceStatusBadge status={request.status}/></li>)}</ul>}</section>}
      {history && (
        <section className="card space-y-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Ansökningshistorik</h2><Link className="btn-secondary" href={`/admin/ansokningar?${personQuery}`}>Alla ansökningar ({history.total})</Link></div>
          {history.applications.length === 0 ? <p>Inga ansökningar att visa.</p> : (
            <ul className="divide-y divide-stone-100">
              {history.applications.map((application) => (
                <li key={application.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                  <Link href={`/admin/ansokningar/${application.id}?${personQuery}`} className="text-brand-700 underline">
                    {application.listing?.title ?? "Öppna ansökan"}
                  </Link>
                  <ApplicationStatusBadge status={application.status} />
                  {application.submittedAt && <span>{new Date(application.submittedAt).toLocaleDateString("sv-SE")}</span>}
                </li>
              ))}
            </ul>
          )}
          <AdminPagination page={page} total={history.total} />
        </section>
      )}
    </div>
  );
}
