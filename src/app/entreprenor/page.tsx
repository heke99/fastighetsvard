import Link from "next/link";
import { notFound } from "next/navigation";
import { SessionUnavailable } from "@/components/ui/PageFeedback";
import { getContractorWorkspaceUser } from "./access";
import { WorkOrderStatusBadge } from "@/components/StatusBadges";
import { AdminPagination, parseAdminPage } from "@/components/admin/AdminPagination";
import { WorkOrderFilters } from "@/components/admin/WorkOrderFilters";
import { WorkOrderSummary } from "@/components/admin/WorkOrderSummary";
import { WorkOrderPhotos } from "@/components/work-orders/WorkOrderPhotos";
import { ContractorWorkOrderActions } from "./ContractorActions";
import { getWorkOrderWorkspaceDetail, listWorkOrderWorkspace } from "@/lib/repositories/work-order-workspace";
import { isWorkOrderScheduleOverdue, parseWorkOrderFilters, workOrderFilterQuery, workspaceRecordId } from "@/lib/work-order-workspace";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { contractorCalendarPeriod, contractorToday } from "@/lib/contractor-calendar";
import { getContractorCalendar } from "@/lib/repositories/contractor-calendar";

export const metadata = { title: "Mina arbetsorder" };

export default async function ContractorPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!await getContractorWorkspaceUser()) return <SessionUnavailable />;
  const params = await searchParams;
  const page = parseAdminPage(params.sida);
  const filters = parseWorkOrderFilters(params, true);
  const query = workOrderFilterQuery(filters);
  const detailId = params.order ? workspaceRecordId(params.order) ? params.order : notFound() : undefined;
  const listHref = `/entreprenor?${new URLSearchParams({ ...query, sida: String(page) })}`;

  const orderHref = (order: string) => `/entreprenor?${new URLSearchParams({ ...query, sida: String(page), order })}`;

  if (detailId) {
    const period = contractorCalendarPeriod({ month: params.manad, day: params.dag });
    const fromCalendar = params.fran === "kalender" && params.manad === period.month;
    const back = fromCalendar ? "/entreprenor/kalender?" + new URLSearchParams({
      manad: period.month, ...(period.day ? { dag: period.day } : {}), sida: String(page),
    }) : listHref;
    const order = await getWorkOrderWorkspaceDetail(detailId, true);
    if (!order) notFound();
    return <div className="space-y-6"><header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">Arbetsorder #{order.orderNumber}</h1><Link href={back} className="btn-secondary">{fromCalendar ? "Tillbaka till kalendern" : "Till mina arbetsorder"}</Link></header><WorkOrderSummary order={order} contractor /><WorkOrderPhotos workOrderId={order.id} contractor /><section className="card space-y-4 p-5" aria-labelledby="contractor-action-heading"><h2 id="contractor-action-heading" className="text-lg font-semibold">Nästa steg</h2><ContractorWorkOrderActions key={`${order.id}:${order.reviewVersion}:${order.status}:${order.scheduledAt ?? ""}`} workOrderId={order.id} status={order.status} reviewVersion={order.reviewVersion} scheduledAt={order.scheduledAt} report={{ timeReported: order.timeReported, cost: order.cost, materialsUsed: order.materialsUsed, notes: order.notes }} /></section></div>;
  }

  const today = contractorToday();
  const [{ items, total }, todayOrders] = await Promise.all([listWorkOrderWorkspace(filters, page, true), getContractorCalendar(today.slice(0, 7), today, 1, 3)]);
  return <div className="space-y-6">
    <header><h1 className="text-2xl font-bold">Mina arbetsorder</h1><p className="mt-1 text-stone-600">Här hittar du uppdragen som ditt företag har fått. Öppna ett uppdrag för att acceptera det, boka en tid och rapportera när arbetet är klart.</p></header>
    <section aria-labelledby="today-orders" className="card space-y-3 p-5"><div className="flex flex-wrap items-center justify-between gap-2"><h2 id="today-orders" className="font-semibold">Dagens arbetsorder ({todayOrders.total})</h2><Link href={`/entreprenor/kalender?manad=${today.slice(0, 7)}&dag=${today}`} className="btn-secondary">Öppna kalendern</Link></div>{todayOrders.items.length ? <ul className="divide-y divide-stone-100">{todayOrders.items.map(order => <li key={order.id}><Link href={orderHref(order.id)} className="flex min-h-11 flex-wrap items-center justify-between gap-2 rounded py-3"><span><span className="font-medium text-brand-800">#{order.orderNumber} · {order.title}</span><span className="block text-sm text-stone-600">{formatViewingDateTime(order.scheduledAt)}</span></span><WorkOrderStatusBadge status={order.status} /></Link></li>)}</ul> : <p className="text-sm text-stone-600">Inga uppdrag är bokade idag.</p>}{todayOrders.total > 3 && <Link href={`/entreprenor/kalender?manad=${today.slice(0, 7)}&dag=${today}`} className="btn-secondary">Visa alla dagens uppdrag</Link>}</section>
    <nav aria-label="Grupper av arbetsorder" className="flex flex-wrap gap-2">{[["active", "Aktiva"], ["new", "Nya"], ["BOOKED", "Bokade"], ["IN_PROGRESS", "Pågående"], ["completed", "Avslutade"], ["all", "Alla"]].map(([status, label]) => <a key={status} href={`/entreprenor?${new URLSearchParams({ ...query, status })}`} className={filters.status === status ? "btn-primary" : "btn-secondary"} aria-current={filters.status === status ? "page" : undefined}>{label}</a>)}</nav>
    <WorkOrderFilters filters={filters} contractor />
    <p className="text-sm text-stone-600">{total} arbetsorder i urvalet.</p>
    {items.length ? <ul className="space-y-3">{items.map(order => <li key={order.id} className={`card p-4 ${order.priority === "URGENT" ? "border-l-4 border-l-red-500" : ""}`}><Link href={orderHref(order.id)} className="flex min-h-11 flex-wrap items-center justify-between gap-3 rounded-md"><div className="min-w-0"><p className="text-sm text-stone-600">#{order.orderNumber}</p><h2 className="break-words font-semibold text-brand-800 underline">{order.title}</h2><p className="mt-1 text-sm text-stone-600">{order.request?.unit?.address ?? order.request?.property?.address ?? "Plats i arbetsbeskrivningen"}{order.request?.room && ` · ${order.request.room}`}</p><p className="mt-1 text-sm text-stone-600">{order.scheduledAt ? formatViewingDateTime(order.scheduledAt) : "Tid ej bokad"}</p>{isWorkOrderScheduleOverdue(order.status, order.scheduledAt) && <p className="mt-1 text-sm font-medium text-amber-800">Bokad tid har passerat</p>}</div><div className="flex flex-wrap items-center gap-2">{order.priority === "URGENT" && <span className="badge bg-red-100 text-red-800">Akut</span>}<WorkOrderStatusBadge status={order.status} /><span className="font-medium text-brand-700">Öppna →</span></div></Link></li>)}</ul> : <div className="card space-y-3 p-8 text-center"><p>{page > 1 ? "Inga arbetsorder finns på den här sidan." : "Inga tilldelade arbetsorder i detta urval."}</p><a href={page > 1 ? `/entreprenor?${new URLSearchParams(query)}` : "/entreprenor?status=all"} className="btn-secondary">{page > 1 ? "Till första sidan" : "Visa alla mina arbetsorder"}</a></div>}
    <AdminPagination page={page} total={total} query={query} />
  </div>;
}
