import { WorkOrderPhotos } from "@/components/work-orders/WorkOrderPhotos";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { WorkOrderStatusBadge } from "@/components/StatusBadges";
import { AdminPagination, parseAdminPage, parseAdminPageSize } from "@/components/admin/AdminPagination";
import { WorkOrderFilters } from "@/components/admin/WorkOrderFilters";
import { WorkOrderActions } from "@/components/admin/WorkOrderActions";
import { WorkOrderSummary } from "@/components/admin/WorkOrderSummary";
import { NotesPanel } from "@/components/admin/NotesPanel";
import { listWorkspaceNotes } from "@/lib/repositories/maintenance-workspace";
import { getWorkOrderWorkspaceDetail, listWorkOrderSupplierChoices, listWorkOrderWorkspace } from "@/lib/repositories/work-order-workspace";
import { isWorkOrderScheduleOverdue, parseWorkOrderFilters, workOrderFilterQuery, workspaceRecordId } from "@/lib/work-order-workspace";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { changeWorkOrderStatusAction } from "../actions";

export const metadata = { title: "Admin – Arbetsorder" };

export default async function AdminWorkOrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId || !hasPermission(user.permissions, "workorders", "read")) redirect("/admin");
  const params = await searchParams;
  const pageSize = parseAdminPageSize(params.sidstorlek);
  const page = parseAdminPage(params.sida, pageSize);
  const filters = parseWorkOrderFilters(params);
  const query = { ...workOrderFilterQuery(filters), sidstorlek: String(pageSize) };
  const detailId = params.order ? workspaceRecordId(params.order) ? params.order : notFound() : undefined;
  const canUpdate = hasPermission(user.permissions, "workorders", "update");
  const suppliers = await listWorkOrderSupplierChoices();
  const listHref = `/admin/arbetsorder?${new URLSearchParams({ ...query, sida: String(page) })}`;

  if (detailId) {
    const order = await getWorkOrderWorkspaceDetail(detailId);
    if (!order) notFound();
    const notePage = parseAdminPage(params.anteckningssida, pageSize);
    const { notes, total: noteTotal } = await listWorkspaceNotes("WORK_ORDER", detailId, notePage, pageSize);
    return <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">Arbetsorder #{order.orderNumber}</h1><Link href={listHref} className="btn-secondary">Till arbetsorderlistan</Link></header>
      <WorkOrderSummary order={order} canReadMaintenance={hasPermission(user.permissions, "maintenance", "read")} />
      <WorkOrderPhotos workOrderId={order.id} />
      {canUpdate && <section className="card space-y-4 p-5" aria-labelledby="order-action-heading"><h2 id="order-action-heading" className="text-lg font-semibold">Hantera arbetsordern</h2><WorkOrderActions key={`${order.id}:${order.reviewVersion}:${order.status}:${order.scheduledAt ?? ""}:${order.invoiceReferenceMissing}`} id={order.id} status={order.status} invoiceReferenceMissing={order.invoiceReferenceMissing} reviewVersion={order.reviewVersion} scheduledAt={order.scheduledAt} report={{ timeReported: order.timeReported, cost: order.cost, materialsUsed: order.materialsUsed, notes: order.notes }} supplierId={order.supplierId} suppliers={suppliers.filter(supplier => supplier.isActive).map(supplier => ({ id: String(supplier.id), name: String(supplier.name) }))} action={changeWorkOrderStatusAction} /></section>}
      <section className="card space-y-3 p-5" aria-labelledby="internal-notes-heading"><h2 id="internal-notes-heading" className="text-lg font-semibold">Interna anteckningar</h2><p className="text-sm text-stone-600">Syns bara för behörig personal, inte för entreprenören eller hyresgästen.</p><NotesPanel entityType="WORK_ORDER" entityId={detailId} notes={notes} canWrite={canUpdate} /><AdminPagination pageSize={pageSize} page={notePage} total={noteTotal} parameter="anteckningssida" query={{ ...query, sida: String(page), order: detailId }} /></section>
    </div>;
  }

  const { items, total } = await listWorkOrderWorkspace(filters, page, false, pageSize);
  return <div className="space-y-6">
    <header><h1 className="text-2xl font-bold">Arbetsorder</h1><p className="mt-1 text-stone-600">Planera arbetet, tilldela uppdrag och följ upp bokningar och slutförda arbeten.</p></header>
    <a href="/admin/arbetsorder?status=invoiced_missing_reference" className="btn-secondary">Fakturerade utan fakturaunderlag</a>
    <WorkOrderFilters pageSize={pageSize} filters={filters} suppliers={suppliers.map(supplier => ({ id: String(supplier.id), name: String(supplier.name), isActive: Boolean(supplier.isActive) }))} />
    <p className="text-sm text-stone-600">{total} arbetsorder i urvalet.</p>
    {items.length ? <ul className="space-y-3">{items.map(order => <li key={order.id} className={`card p-4 ${order.priority === "URGENT" ? "border-l-4 border-l-red-500" : ""}`}><Link href={`/admin/arbetsorder?${new URLSearchParams({ ...query, sida: String(page), order: order.id })}`} className="flex min-h-11 flex-wrap items-center justify-between gap-3 rounded-md"><div className="min-w-0"><p className="text-sm text-stone-600">#{order.orderNumber} · {order.supplier?.name ?? "Internt / ej tilldelad"}</p><h2 className="break-words font-semibold text-brand-800 underline">{order.title}</h2><p className="mt-1 text-sm text-stone-600">{order.request?.unit?.address ?? order.request?.property?.address ?? "Plats i arbetsbeskrivningen"}{order.scheduledAt ? ` · ${formatViewingDateTime(order.scheduledAt)}` : " · Tid ej bokad"}</p>{isWorkOrderScheduleOverdue(order.status, order.scheduledAt) && <p className="mt-1 text-sm font-medium text-amber-800">Bokad tid har passerat</p>}</div><div className="flex flex-wrap items-center gap-2">{order.priority === "URGENT" && <span className="badge bg-red-100 text-red-800">Akut</span>}<WorkOrderStatusBadge status={order.status} /><span className="font-medium text-brand-700">Öppna →</span></div></Link></li>)}</ul> : <div className="card space-y-3 p-8 text-center"><p>{page > 1 ? "Inga arbetsorder finns på den här sidan." : "Inga arbetsorder i detta urval."}</p><a href={page > 1 ? `/admin/arbetsorder?${new URLSearchParams(query)}` : "/admin/arbetsorder?status=all"} className="btn-secondary">{page > 1 ? "Till första sidan" : "Visa alla arbetsorder"}</a></div>}
    <AdminPagination pageSize={pageSize} page={page} total={total} query={query} />
  </div>;
}
