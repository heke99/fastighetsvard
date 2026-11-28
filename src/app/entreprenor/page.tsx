import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { isContractorAccount } from "@/lib/role-routing";
import { WorkOrderStatusBadge } from "@/components/StatusBadges";
import { AdminPagination, parseAdminPage } from "@/components/admin/AdminPagination";
import { WorkOrderFilters } from "@/components/admin/WorkOrderFilters";
import { WorkOrderSummary } from "@/components/admin/WorkOrderSummary";
import { ContractorWorkOrderActions } from "./ContractorActions";
import { getWorkOrderWorkspaceDetail, listWorkOrderWorkspace } from "@/lib/repositories/work-order-workspace";
import { isWorkOrderScheduleOverdue, parseWorkOrderFilters, workOrderFilterQuery, workspaceRecordId } from "@/lib/work-order-workspace";
import { formatViewingDateTime } from "@/lib/viewing-time";

export const metadata = { title: "Mina arbetsorder" };

export default async function ContractorPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getCurrentUser();
  if (!user?.supplierId || !user.organizationId || !isContractorAccount(user.roleSlugs)) redirect("/logga-in");
  const params = await searchParams;
  const page = parseAdminPage(params.sida);
  const filters = parseWorkOrderFilters(params, true);
  const query = workOrderFilterQuery(filters);
  const detailId = params.order ? workspaceRecordId(params.order) ? params.order : notFound() : undefined;
  const listHref = `/entreprenor?${new URLSearchParams({ ...query, sida: String(page) })}`;

  if (detailId) {
    const order = await getWorkOrderWorkspaceDetail(detailId, true);
    if (!order) notFound();
    return <div className="space-y-6"><header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">Arbetsorder #{order.orderNumber}</h1><Link href={listHref} className="btn-secondary">Till mina arbetsorder</Link></header><WorkOrderSummary order={order} contractor /><section className="card space-y-4 p-5" aria-labelledby="contractor-action-heading"><h2 id="contractor-action-heading" className="text-lg font-semibold">Nästa steg</h2><ContractorWorkOrderActions key={`${order.id}:${order.status}`} workOrderId={order.id} status={order.status} scheduledAt={order.scheduledAt} /></section></div>;
  }

  const { items, total } = await listWorkOrderWorkspace(filters, page, true);
  return <div className="space-y-6">
    <header><h1 className="text-2xl font-bold">Mina arbetsorder</h1><p className="mt-1 text-stone-600">Uppdrag tilldelade ditt företag. Öppna ett uppdrag för att acceptera, boka och färdigrapportera.</p></header>
    <WorkOrderFilters filters={filters} contractor />
    <p className="text-sm text-stone-600">{total} arbetsorder i urvalet.</p>
    {items.length ? <ul className="space-y-3">{items.map(order => <li key={order.id} className={`card p-4 ${order.priority === "URGENT" ? "border-l-4 border-l-red-500" : ""}`}><Link href={`/entreprenor?${new URLSearchParams({ ...query, sida: String(page), order: order.id })}`} className="flex min-h-11 flex-wrap items-center justify-between gap-3 rounded-md"><div className="min-w-0"><p className="text-sm text-stone-600">#{order.orderNumber}</p><h2 className="break-words font-semibold text-brand-800 underline">{order.title}</h2><p className="mt-1 text-sm text-stone-600">{order.request?.unit?.address ?? order.request?.property?.address ?? "Plats i arbetsbeskrivningen"}{order.request?.room && ` · ${order.request.room}`}</p><p className="mt-1 text-sm text-stone-600">{order.scheduledAt ? formatViewingDateTime(order.scheduledAt) : "Tid ej bokad"}</p>{isWorkOrderScheduleOverdue(order.status, order.scheduledAt) && <p className="mt-1 text-sm font-medium text-amber-800">Bokad tid har passerat</p>}</div><div className="flex flex-wrap items-center gap-2">{order.priority === "URGENT" && <span className="badge bg-red-100 text-red-800">Akut</span>}<WorkOrderStatusBadge status={order.status} /><span className="font-medium text-brand-700">Öppna →</span></div></Link></li>)}</ul> : <div className="card space-y-3 p-8 text-center"><p>{page > 1 ? "Inga arbetsorder finns på den här sidan." : "Inga tilldelade arbetsorder i detta urval."}</p><Link href={page > 1 ? `/entreprenor?${new URLSearchParams(query)}` : "/entreprenor?status=all"} className="btn-secondary">{page > 1 ? "Till första sidan" : "Visa alla mina arbetsorder"}</Link></div>}
    <AdminPagination page={page} total={total} query={query} />
  </div>;
}
