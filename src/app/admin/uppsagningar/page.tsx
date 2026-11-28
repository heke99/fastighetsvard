import {AdminPagination,parseAdminPage} from "@/components/admin/AdminPagination";
import { redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { ActionForm } from "@/components/admin/ActionForm";
import { MoveChecklistForm } from "@/components/admin/MoveChecklistForm";
import { cancelRequestedTerminationAction, runMoveWorkflowAction } from "../move-workflow-actions";
import { listAdminTerminations } from "@/lib/repositories/admin-records";

export const metadata = { title: "Admin – Uppsägningar" };

const statusLabels: Record<string, string> = {
  REQUESTED: "Begärd",
  CONFIRMED: "Bekräftad",
  INSPECTION_BOOKED: "Besiktning bokad",
  COMPLETED: "Slutförd",
  CANCELLED: "Avbruten",
};

export default async function AdminTerminationsPage({searchParams}:{searchParams:Promise<{sida?:string|string[];period?:string|string[]}>}) {
  const user = await getCurrentUser();
  if (!user?.organizationId || !hasPermission(user.permissions, "terminations", "read")) {
    redirect("/admin");
  }

  const canUpdate = hasPermission(user.permissions, "contracts", "update");
  const query = await searchParams;
  const page=parseAdminPage(query.sida);
  const upcoming = query.period === "30";
  const {items:terminations,total}=await listAdminTerminations(user.organizationId,page,upcoming);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-stone-900">Uppsägningar</h1>
      <nav aria-label="Filtrera uppsägningar" className="flex flex-wrap gap-2"><Link href="/admin/uppsagningar" aria-current={!upcoming ? "page" : undefined} className={!upcoming ? "btn-primary" : "btn-secondary"}>Alla</Link><Link href="/admin/uppsagningar?period=30" aria-current={upcoming ? "page" : undefined} className={upcoming ? "btn-primary" : "btn-secondary"}>Utflyttning inom 30 dagar</Link></nav>
      <div className="card overflow-x-auto">
        <table role="table" className="admin-responsive-table w-full min-w-[800px] text-sm">
          <caption className="sr-only">Uppsägningar</caption>
          <thead role="rowgroup">
            <tr role="row" className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
              <th role="columnheader" scope="col" className="px-4 py-3">Avtal</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Objekt</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Begärd av</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Begärd</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Slutdatum</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Typ</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="divide-y divide-stone-100">
            {terminations.length === 0 && (
              <tr role="row"><td role="cell" colSpan={7} className="px-4 py-8 text-center text-stone-500">Inga uppsägningar.</td></tr>
            )}
            {terminations.map((t) => (
              <tr role="row" key={t.id} className="hover:bg-stone-50">
                <td role="cell" data-label="Avtal" className="px-4 py-3 font-medium text-stone-900">{t.contract?.contractNumber ?? "–"}</td>
                <td role="cell" data-label="Objekt" className="px-4 py-3">{t.contract?.unit ? `${t.contract.unit.unitNumber} · ${t.contract.unit.address}` : "–"}</td>
                <td role="cell" data-label="Begärd av" className="px-4 py-3">{t.requestedBy ? `${t.requestedBy.firstName} ${t.requestedBy.lastName}` : "–"}</td>
                <td role="cell" data-label="Begärd" className="px-4 py-3">{new Date(t.requestedAt).toLocaleDateString("sv-SE")}</td>
                <td role="cell" data-label="Slutdatum" className="px-4 py-3 font-medium">
                  {t.effectiveEndDate ? new Date(t.effectiveEndDate).toLocaleDateString("sv-SE") : "–"}
                </td>
                <td role="cell" data-label="Typ" className="px-4 py-3">
                  {t.isInternalTransfer ? (
                    <span className="badge bg-brand-700 text-white">Intern flytt</span>
                  ) : (
                    "Ordinarie"
                  )}
                </td>
                <td role="cell" data-label="Status" className="px-4 py-3">
                  <span className="badge bg-stone-100 text-stone-700">{statusLabels[t.status]}</span>
                  {canUpdate && t.status === "REQUESTED" && (
                    <ActionForm action={runMoveWorkflowAction} submitLabel="Bekräfta uppsägning"
                      submitClassName="btn-secondary" className="mt-2 space-y-1">
                      <input type="hidden" name="id" value={t.id} />
                      <input type="hidden" name="version" value={t.version} />
                      <input type="hidden" name="intent" value="confirm_termination" />
                    </ActionForm>
                  )}
                  {canUpdate && t.status === "REQUESTED" && (
                    <details className="mt-3"><summary className="cursor-pointer py-2">Återta begäran</summary>
                      <ActionForm action={cancelRequestedTerminationAction} submitLabel="Återta uppsägningsbegäran" submitClassName="btn-secondary">
                        <input type="hidden" name="id" value={t.id}/><input type="hidden" name="version" value={t.version}/>
                        <label className="label">Anledning<textarea name="reason" className="input" maxLength={500} required/></label>
                        <label className="flex gap-2 items-start"><input type="checkbox" name="confirm" value="1" required/>Bekräfta återtagande</label>
                      </ActionForm></details>
                  )}
                  {canUpdate && ["CONFIRMED", "INSPECTION_BOOKED"].includes(t.status)
                    && ["PENDING", "IN_PROGRESS"].includes(t.moveOut?.status) && (
                    t.effectiveEndDate && Date.parse(t.effectiveEndDate + (/Z$/.test(t.effectiveEndDate) ? "" : "Z")) <= Date.now()
                      ? <MoveChecklistForm id={t.moveOut.id} intent="move_out" version={t.version} />
                      : <p className="mt-1 text-xs text-stone-600">Kan slutföras från slutdatumet.</p>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <AdminPagination page={page} total={total} query={upcoming ? { period: "30" } : {}} />
    </div>
  );
}
