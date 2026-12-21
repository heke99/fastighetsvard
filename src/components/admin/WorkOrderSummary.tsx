import Link from "next/link";
import { WorkOrderStatusBadge } from "@/components/StatusBadges";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { isWorkOrderScheduleOverdue, WORK_ORDER_PRIORITIES } from "@/lib/work-order-workspace";

type Row = Record<string, any>;
export function WorkOrderSummary({ order, contractor = false, canReadMaintenance = false }: { order: Row; contractor?: boolean; canReadMaintenance?: boolean }) {
  const request = order.request;
  const address = [request?.unit, request?.property].find(location => typeof location?.address === "string" && location.address.trim() && typeof location.city === "string" && location.city.trim()) ?? [request?.unit, request?.property].find(location => location?.address?.trim());
  const addressLabel = [address?.address?.trim(), address?.city?.trim()].filter(Boolean).join(", ");
  return <section className="card min-w-0 space-y-4 p-5 [overflow-wrap:anywhere]" aria-labelledby="work-order-heading">
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1"><p className="text-sm text-stone-600">Arbetsorder #{order.orderNumber}</p><h2 id="work-order-heading" className="mt-1 break-words text-xl font-semibold">{order.title}</h2><p className="mt-1 text-sm text-stone-600">{addressLabel || "Platsen framgår av arbetsbeskrivningen"}</p></div><WorkOrderStatusBadge status={order.status} /></div>
    <p className="break-words whitespace-pre-wrap text-stone-700">{order.description}</p>
    {address?.address && address?.city && <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${address.address}, ${address.city}, Sverige`)}`} target="_blank" rel="noopener noreferrer" className="btn-secondary">Visa vägbeskrivning <span className="sr-only">i Google Maps, öppnas i ny flik</span></a>}
    <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
      <div><dt className="font-semibold">Prioritet</dt><dd>{WORK_ORDER_PRIORITIES[order.priority as keyof typeof WORK_ORDER_PRIORITIES] ?? order.priority}</dd></div>
      {!contractor && <div><dt className="font-semibold">Ansvarig</dt><dd>{order.supplier?.name ?? order.assignee?.name ?? "Internt / ännu inte tilldelad"}</dd></div>}
      <div><dt className="font-semibold">Bokad tid</dt><dd>{order.scheduledAt ? formatViewingDateTime(order.scheduledAt) : "Ingen tid bokad"}{isWorkOrderScheduleOverdue(order.status, order.scheduledAt) && <span className="mt-1 block font-medium text-amber-800">Bokningstiden har passerat – följ upp arbetet.</span>}</dd></div>
      <div><dt className="font-semibold">Skapad</dt><dd>{formatViewingDateTime(order.createdAt)}</dd></div>
      {order.completedAt && <div><dt className="font-semibold">Färdigrapporterad</dt><dd>{formatViewingDateTime(order.completedAt)}</dd></div>}
      {!contractor && (order.status === "INVOICED" || order.invoiceReference) && <div><dt className="font-semibold">Fakturareferens</dt><dd>{order.invoiceReference?.trim() || "Underlag saknas"}</dd></div>}
      {order.approvedAt && <div><dt className="font-semibold">Godkänd</dt><dd>{formatViewingDateTime(order.approvedAt)}</dd></div>}
      {request?.contactPhone && <div><dt className="font-semibold">Kontakt för tillträde</dt><dd><a className="inline-flex min-h-11 items-center text-brand-700 underline" href={`tel:${request.contactPhone}`}>{request.contactPhone}</a></dd></div>}
      {request?.propertyId && !request.unitId && <div><dt className="font-semibold">Plats</dt><dd>Gemensamt utrymme</dd></div>}
      {request?.unit?.unitNumber && <div><dt className="font-semibold">Objektsnummer</dt><dd>{request.unit.unitNumber}</dd></div>}
      {request?.room && <div><dt className="font-semibold">Rum eller område</dt><dd>{request.room}</dd></div>}
      {request?.preferredTime && <div><dt className="font-semibold">Önskad tid</dt><dd>{request.preferredTime}</dd></div>}
      {request && <div><dt className="font-semibold">Huvudnyckel</dt><dd>{!request.unitId ? "Ej tillämpligt" : request.masterKeyAllowed ? "Hyresgästen tillåter huvudnyckel" : "Huvudnyckel är inte tillåten"}</dd></div>}
      {request && <div><dt className="font-semibold">Husdjur</dt><dd>{!request.unitId ? "Ej tillämpligt" : request.petsInHome ? "Husdjur finns i bostaden" : "Inga husdjur angivna"}</dd></div>}
      {order.accessInfo && <div className="sm:col-span-2"><dt className="font-semibold">Tillträdesinformation</dt><dd className="break-words whitespace-pre-wrap">{order.accessInfo}</dd></div>}
    </dl>
    {!contractor && canReadMaintenance && request && <Link href={`/admin/felanmalan?arende=${encodeURIComponent(request.id)}`} className="btn-secondary">Öppna felanmälan #{request.requestNumber}</Link>}
    {(order.timeReported != null || order.materialsUsed || order.notes || order.cost != null) && <section className="space-y-3 border-t border-stone-200 pt-4" aria-labelledby="work-report-heading"><h3 id="work-report-heading" className="font-semibold">Inskickad arbetsrapport</h3><dl className="grid gap-3 text-sm sm:grid-cols-2"><div><dt className="font-semibold">Arbetad tid</dt><dd>{order.timeReported != null ? `${Number(order.timeReported).toLocaleString("sv-SE")} timmar` : "Inte rapporterad"}</dd></div><div><dt className="font-semibold">Kostnad</dt><dd>{order.cost != null ? `${Number(order.cost).toLocaleString("sv-SE", { maximumFractionDigits: 2 })} kr` : "Inte rapporterad"}</dd></div>{order.materialsUsed && <div><dt className="font-semibold">Material</dt><dd className="break-words whitespace-pre-wrap">{order.materialsUsed}</dd></div>}{order.notes && <div><dt className="font-semibold">Utfört arbete</dt><dd className="break-words whitespace-pre-wrap">{order.notes}</dd></div>}</dl></section>}
  </section>;
}
