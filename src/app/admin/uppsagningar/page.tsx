import {AdminPagination,parseAdminPage,parseAdminPageSize} from "@/components/admin/AdminPagination";
import { redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission, propertyScopeForPermission, propertyScopeIncludes } from "@/lib/permissions";
import { ActionForm } from "@/components/admin/ActionForm";
import { MoveOutInspections } from "@/components/admin/MoveOutInspections";
import { listAdminMoveOutInspections, listInspectionAssignments } from "@/lib/repositories/move-out-inspections";
import { MoveOutChecklist } from "@/components/admin/MoveOutChecklist";
import { listMoveOutEvidence } from "@/lib/repositories/move-out-steps";
import { cancelRequestedTerminationAction, runMoveWorkflowAction } from "../move-workflow-actions";
import { listAdminTerminations } from "@/lib/repositories/admin-records";
import { contractDateLabel, isTerminationDue, terminationStatusLabel } from "@/lib/contract-presentation";

export const metadata = { title: "Admin – Uppsägningar" };



export default async function AdminTerminationsPage({searchParams}:{searchParams:Promise<{ sidstorlek?: string | string[];sida?:string|string[];period?:string|string[]}>}) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId || !hasPermission(user.permissions, "terminations", "read")) {
    redirect("/admin");
  }

  const canUpdate = hasPermission(user.permissions, "contracts", "update");
  const canReadContract = hasPermission(user.permissions, "contracts", "read");
  const canReadUnit = hasPermission(user.permissions, "units", "read");
  const canReadPeople = propertyScopeForPermission(user, "persons", "read") === null;
  const listingReadScope = propertyScopeForPermission(user, "listings", "read");
  const listingCreateScope = propertyScopeForPermission(user, "listings", "create");
  const query = await searchParams;
  const pageSize = parseAdminPageSize((await searchParams).sidstorlek);
  const page=parseAdminPage(query.sida, pageSize);
  const upcoming = query.period === "30";
  const {items:terminations,total}=await listAdminTerminations(user.organizationId,page,upcoming,pageSize);
  const canAssign = canUpdate && hasPermission(user.permissions, "inspections", "update");
  const moveOutIds = terminations.flatMap(item => item.moveOut ? [String(item.id)] : []);
  const [moveOutEvidence, inspections, assignments] = await Promise.all([
    listMoveOutEvidence(user.organizationId, canUpdate ? terminations.flatMap(item => item.moveOut ? [String(item.moveOut.id)] : []) : []),
    listAdminMoveOutInspections(user.organizationId, moveOutIds),
    canAssign ? listInspectionAssignments(moveOutIds) : undefined,
  ]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-stone-900">Uppsägningar</h1>
      {canReadContract && <p><Link href="/admin/omflyttningar" className="btn-secondary">Interna omflyttningar</Link></p>}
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
                <td role="cell" data-label="Avtal" className="px-4 py-3 font-medium text-stone-900">{canReadContract && t.contract ? <Link href={`/admin/avtal?avtal=${encodeURIComponent(t.contract.id)}`} className="inline-flex min-h-11 items-center text-brand-700 underline">{t.contract.contractNumber}</Link> : t.contract?.contractNumber ?? "–"}</td>
                <td role="cell" data-label="Objekt" className="px-4 py-3">{t.contract?.unit ? canReadUnit ? <Link href={`/admin/objekt/${encodeURIComponent(t.contract.unit.id)}`} className="inline-flex min-h-11 items-center text-brand-700 underline">{t.contract.unit.unitNumber} · {t.contract.unit.address}</Link> : `${t.contract.unit.unitNumber} · ${t.contract.unit.address}` : "–"}</td>
                <td role="cell" data-label="Begärd av" className="px-4 py-3">{t.requestedBy ? `${t.requestedBy.firstName} ${t.requestedBy.lastName}` : "–"}</td>
                <td role="cell" data-label="Begärd" className="px-4 py-3">{contractDateLabel(t.requestedAt)}</td>
                <td role="cell" data-label="Slutdatum" className="px-4 py-3 font-medium">
                  {t.effectiveEndDate ? contractDateLabel(t.effectiveEndDate) : "–"}{t.status === "REQUESTED" && <span className="block text-xs font-normal text-stone-600">Föreslaget – ej bekräftat</span>}{t.status === "CANCELLED" && <span className="block text-xs font-normal text-stone-600">Återtagen – inte gällande</span>}
                </td>
                <td role="cell" data-label="Typ" className="px-4 py-3">
                  {t.isInternalTransfer ? (
                    <div className="space-y-2"><span className="badge bg-brand-700 text-white">Intern flytt</span>{t.status !== "CANCELLED" && <p className="max-w-xs text-xs text-stone-600">Samordna tillträde, avflyttning och fakturering för båda avtalen. Kontrollera det nya avtalets status innan du bekräftar slutdatum.</p>}{canReadContract && canReadPeople && t.requestedBy?.protectedIdentity === false && typeof t.requestedByPersonId === "string" && <Link className="inline-flex min-h-11 items-center text-brand-700 underline" href={`/admin/avtal?person=${encodeURIComponent(t.requestedByPersonId)}`}>Granska personens avtal</Link>}</div>
                  ) : (
                    "Ordinarie"
                  )}
                </td>
                <td role="cell" data-label="Status" className="px-4 py-3">
                  <span className="badge bg-stone-100 text-stone-700">{terminationStatusLabel(t.status)}</span>
                  {t.status !== "CANCELLED" && <ol className="my-3 space-y-1 text-xs text-stone-600" aria-label="Från uppsägning till ny annonsering"><li>1. Uppsägning: {t.status === "REQUESTED" ? "väntar på bekräftelse" : "bekräftad"}</li><li>2. Avflyttning: {t.moveOut?.status === "COMPLETED" ? "slutförd" : "checklista återstår"}</li><li>3. Ny annonsering: granska objekt och annons efter avflyttningen</li></ol>}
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
                        <label className="flex min-h-11 gap-2 items-start"><input type="checkbox" name="confirm" value="1" required className="mt-1 h-5 w-5 shrink-0"/>Bekräfta återtagande</label>
                      </ActionForm></details>
                  )}
                  {t.moveOut && ["CONFIRMED", "INSPECTION_BOOKED", "COMPLETED"].includes(t.status) && (
                    <MoveOutInspections assignments={assignments} terminationId={t.id} version={t.version} inspections={inspections.get(t.id) ?? []}
                      editable={canUpdate && ["CONFIRMED", "INSPECTION_BOOKED"].includes(t.status)} />
                  )}
                  {canUpdate && t.moveOut && ["PENDING", "IN_PROGRESS", "COMPLETED"].includes(t.moveOut.status) && (
                    <MoveOutChecklist id={t.moveOut.id} version={t.version} due={isTerminationDue(t.effectiveEndDate)}
                      editable={["CONFIRMED", "INSPECTION_BOOKED"].includes(t.status)}
                      evidence={moveOutEvidence.get(t.moveOut.id) ?? []} />
                  )}
                  {t.status === "COMPLETED" && t.contract?.unit && <div className="mt-3 space-y-2"><p className="text-sm text-stone-600">Avflyttningen är slutförd. Granska objektets tillgänglighet och befintliga annonser inför nästa uthyrning.</p><div className="flex flex-wrap gap-2">{propertyScopeIncludes(listingReadScope, t.contract.unit.propertyId) && <Link href={`/admin/annonser?objekt=${encodeURIComponent(t.contract.unit.id)}`} className="btn-secondary">Granska objektets annonser</Link>}{propertyScopeIncludes(listingCreateScope, t.contract.unit.propertyId) && <Link href={`/admin/annonser?vy=ny&objekt=${encodeURIComponent(t.contract.unit.id)}`} className="btn-secondary">Förbered ny annons</Link>}</div></div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <AdminPagination page={page} pageSize={pageSize} total={total} query={upcoming ? { period: "30" } : {}} />
    </div>
  );
}
