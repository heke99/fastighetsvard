import {AdminPagination,parseAdminPage} from "@/components/admin/AdminPagination";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { WorkOrderStatusBadge } from "@/components/StatusBadges";
import { changeWorkOrderStatusAction } from "../actions";
import { workOrderTransitions } from "@/lib/state-machines";
import { formatSek } from "@/components/ListingCard";
import { ActionForm } from "@/components/admin/ActionForm";
import type { WorkOrderStatus } from "@/lib/database-types";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { listAdminSuppliers, listAdminWorkOrders } from "@/lib/repositories/admin-records";

const orderActions: Record<WorkOrderStatus, string> = {
  CREATED: "Skapa",
  OFFERED: "Erbjud",
  ACCEPTED: "Acceptera",
  REJECTED: "Avvisa",
  BOOKED: "Boka",
  IN_PROGRESS: "Påbörja",
  DONE: "Markera som klar",
  APPROVED: "Godkänn",
  INVOICED: "Markera som fakturerad",
  CANCELLED: "Avbryt",
};

export const metadata = { title: "Admin – Arbetsorder" };

export default async function AdminWorkOrdersPage({searchParams}:{searchParams:Promise<{sida?:string|string[]}>}) {
  const user = await getCurrentUser();
  if (!user?.organizationId || !hasPermission(user.permissions, "workorders", "read")) {
    redirect("/admin");
  }

  const canUpdate = hasPermission(user.permissions, "workorders", "update");
  const page=parseAdminPage((await searchParams).sida);
  const [{items:workOrders,total}, suppliers] = await Promise.all([
    listAdminWorkOrders(user.organizationId,page),
    canUpdate ? listAdminSuppliers(user.organizationId, true) : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-stone-900">Arbetsorder</h1>

      <div className="card overflow-x-auto">
        <table role="table" className="admin-responsive-table w-full min-w-[900px] text-sm">
          <caption className="sr-only">Arbetsorder</caption>
          <thead role="rowgroup">
            <tr role="row" className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
              <th role="columnheader" scope="col" className="px-4 py-3">Nr</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Rubrik</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Entreprenör</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Felanmälan</th>
              <th role="columnheader" scope="col" className="px-4 py-3 text-right">Tid (h)</th>
              <th role="columnheader" scope="col" className="px-4 py-3 text-right">Kostnad</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Status</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Åtgärder</th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="divide-y divide-stone-100">
            {workOrders.length === 0 && (
              <tr role="row"><td role="cell" colSpan={8} className="px-4 py-8 text-center text-stone-500">Inga arbetsorder.</td></tr>
            )}
            {workOrders.map((wo) => (
              <tr role="row" key={wo.id} className="hover:bg-stone-50">
                <td role="cell" data-label="Nr" className="px-4 py-3 font-medium text-stone-900">#{wo.orderNumber}</td>
                <td role="cell" data-label="Rubrik" className="px-4 py-3">
                  {wo.title}
                  {(["DONE", "APPROVED", "INVOICED"].includes(wo.status) || wo.materialsUsed || wo.notes) && (
                    <details className="mt-2 text-sm">
                      <summary className="cursor-pointer font-medium text-brand-700">Arbetsrapport</summary>
                      <dl className="mt-2 space-y-1">
                        <div><dt className="font-medium">Material</dt><dd className="whitespace-pre-wrap">{wo.materialsUsed || "–"}</dd></div>
                        <div><dt className="font-medium">Kommentar</dt><dd className="whitespace-pre-wrap">{wo.notes || "–"}</dd></div>
                      </dl>
                    </details>
                  )}
                </td>
                <td role="cell" data-label="Entreprenör" className="px-4 py-3">{wo.supplier?.name ?? "Intern"}</td>
                <td role="cell" data-label="Felanmälan" className="px-4 py-3">
                  {wo.request ? `#${wo.request.requestNumber} · ${wo.request.unit?.address ?? ""}` : "–"}
                </td>
                <td role="cell" data-label="Tid (h)" className="px-4 py-3 text-right">{wo.timeReported != null ? Number(wo.timeReported) : "–"}</td>
                <td role="cell" data-label="Kostnad" className="px-4 py-3 text-right">{wo.cost != null ? `${formatSek(wo.cost)} kr` : "–"}</td>
                <td role="cell" data-label="Status" className="px-4 py-3">
                  <WorkOrderStatusBadge status={wo.status} />
                  {wo.scheduledAt && (
                    <p className="mt-1 text-xs text-stone-500">{formatViewingDateTime(wo.scheduledAt)}</p>
                  )}
                </td>
                <td role="cell" data-label="Åtgärder" className="px-4 py-3">
                  {canUpdate && (
                    <div className="flex flex-wrap gap-1.5">
                      {(workOrderTransitions[wo.status] ?? []).map((next) => (
                        <ActionForm key={next} action={changeWorkOrderStatusAction}
                          submitLabel={next === "BOOKED" && wo.status === "BOOKED" ? "Boka om" : orderActions[next]} submitClassName="btn-secondary"
                          className="space-y-2">
                          <input type="hidden" name="workOrderId" value={wo.id} />
                          <input type="hidden" name="expectedStatus" value={wo.status} />
                          <input type="hidden" name="toStatus" value={next} />
                          {next === "OFFERED" && (
                            <div>
                              <label className="label" htmlFor={`supplier-${wo.id}`}>Entreprenör för erbjudandet</label>
                              <select id={`supplier-${wo.id}`} name="offeredSupplierId"
                                defaultValue={wo.supplierId ?? ""} required className="input">
                                <option value="">Välj entreprenör</option>
                                {suppliers.map((supplier) => (
                                  <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
                                ))}
                              </select>
                            </div>
                          )}
                          {next === "BOOKED" && (
                            <div>
                              <label className="label" htmlFor={`booking-${wo.id}`}>
                                {wo.scheduledAt ? "Ny bokningstid (valfritt)" : "Datum och tid (svensk tid)"}
                              </label>
                              <input id={`booking-${wo.id}`} name="scheduledAt" type="datetime-local"
                                required={!wo.scheduledAt || wo.status === "BOOKED"} className="input" />
                            </div>
                          )}
                          {next === "DONE" && <div className="grid gap-2">
                            <label className="label">Arbetad tid (h)<input className="input" type="number" name="timeReported" min="0" step="0.01" required /></label>
                            <label className="label">Kostnad (kr)<input className="input" type="number" name="cost" min="0" step="0.01" /></label>
                            <label className="label">Material<input className="input" name="materialsUsed" /></label>
                            <label className="label">Kommentar<input className="input" name="notes" /></label>
                          </div>}
                        </ActionForm>
                      ))}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <AdminPagination page={page} total={total}/>
    </div>
  );
}
