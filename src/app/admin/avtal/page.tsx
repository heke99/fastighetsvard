import { QueryForm } from "@/components/QueryForm";
import {AdminPagination,parseAdminPage,parseAdminPageSize} from "@/components/admin/AdminPagination";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { formatStockholmDateTimeInput } from "@/lib/stockholm-time";
import { confirmMoveInPlanAction } from "../move-workflow-actions";
import { MoveChecklistForm } from "@/components/admin/MoveChecklistForm";
import { AdminContractStatus } from "@/components/admin/AdminContractStatus";
import { contractStatusText } from "@/components/StatusBadges";
import { changeContractStatusFormAction } from "./workflow-actions";
import { ReviewedDraftForm } from "@/components/admin/ReviewedDraftForm";
import { ActionForm } from "@/components/admin/ActionForm";
import { contractTransitions } from "@/lib/state-machines";
import { formatSek } from "@/components/ListingCard";
import { listAdminContracts, canFilterAdminPerson } from "@/lib/repositories/admin-records";
import { ContractPartySigningStatus } from "@/components/admin/ContractPartySigningStatus";

export const metadata = { title: "Admin – Avtal" };

export default async function AdminContractsPage({
  searchParams,
}: {
  searchParams: Promise<{ sidstorlek?: string | string[]; status?: string; sida?: string|string[]; person?: string|string[]; avtal?: string|string[] }>;
}) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId || !hasPermission(user.permissions, "contracts", "read")) {
    redirect("/admin");
  }
  const {status,sida,person,avtal}=await searchParams;
  const detailId = typeof avtal === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(avtal) ? avtal : undefined;
  if (avtal && !detailId) notFound();
  const personId = typeof person === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(person) ? person : undefined;
  if (person && (!personId || !await canFilterAdminPerson(user.organizationId, personId))) notFound();
  const pageSize = parseAdminPageSize((await searchParams).sidstorlek);
  const page=parseAdminPage(sida, pageSize);

  const {items:contracts,total} = await listAdminContracts(user.organizationId, detailId ? undefined : status, detailId ? 1 : page, personId, detailId, pageSize);
  if (detailId && contracts.length === 0) notFound();

  const canApprove = hasPermission(user.permissions, "contracts", "approve");
  const canUpdate = hasPermission(user.permissions, "contracts", "update");
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", dateStyle: "short" }).format(new Date());

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold text-stone-900">Avtal</h1><QueryForm className="flex flex-wrap items-center gap-2"><input type="hidden" name="sidstorlek" value={pageSize} />{personId && <input type="hidden" name="person" value={personId} />}<label htmlFor="status">Status</label><select className="input w-auto" id="status" name="status" defaultValue={status??""}><option value="">Alla</option><option value="awaiting_signature">Väntar på signering</option><optgroup label="Inflyttning"><option value="move_in_30_days">Avtalsstart inom 30 dagar</option><option value="move_in_overdue">Avtalsstart passerad</option><option value="move_in_unbooked">Ännu obokad</option><option value="move_in_time_passed">Bokad tid passerad</option><option value="move_in_completed">Slutförda inflyttningar</option><option value="move_in_waiting_activation">Väntar på aktivering</option></optgroup>{["DRAFT","INTERNAL_REVIEW","APPROVED","SENT_FOR_SIGNING","PARTIALLY_SIGNED","SIGNED","ACTIVE","TERMINATED","ENDED","RESCINDED","ARCHIVED"].map(s=><option key={s} value={s}>{contractStatusText(s)}</option>)}</select><button className="btn-secondary" type="submit">Filtrera</button></QueryForm></header>

      {detailId && <p><Link href="/admin/avtal" className="btn-secondary">Visa alla avtal</Link></p>}
      <p><Link href="/admin/omflyttningar" className="btn-secondary">Interna omflyttningar</Link></p>
      {personId && <div className="card p-3 flex flex-wrap gap-3 items-center"><p className="text-sm">Här visas avtalen för den person du har valt.</p><Link className="btn-secondary" href="/admin/avtal">Visa alla</Link></div>}
      <div className="card overflow-x-auto">
        <table role="table" className="admin-responsive-table w-full min-w-[900px] text-sm">
          <caption className="sr-only">Avtal</caption>
          <thead role="rowgroup">
            <tr role="row" className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
              <th role="columnheader" scope="col" className="px-4 py-3">Avtalsnr</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Objekt</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Hyresgäst</th>
              <th role="columnheader" scope="col" className="px-4 py-3 text-right">Hyra</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Start</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Status</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Åtgärder</th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="divide-y divide-stone-100">
            {contracts.length === 0 && (
              <tr role="row"><td role="cell" colSpan={7} className="px-4 py-8 text-center text-stone-500">Inga avtal.</td></tr>
            )}
            {contracts.map((c) => {
              const tenants = c.parties
                .filter((p) => ["TENANT", "CO_TENANT"].includes(p.role))
                .map((p) => p.person ? `${p.person.firstName} ${p.person.lastName}` : "Personuppgift saknas")
                .join(", ");
              return (
                <tr role="row" id={`avtal-${c.id}`} key={c.id} className="hover:bg-stone-50">
                  <td role="cell" data-label="Avtalsnr" className="px-4 py-3 font-medium text-stone-900">
                    {c.contractNumber}
                    {c.isImported && <span className="badge ml-1.5 bg-stone-100 text-stone-600">Importerat</span>}
                  </td>
                  <td role="cell" data-label="Objekt" className="px-4 py-3">{c.unit ? `${c.unit.unitNumber} · ${c.unit.address}` : "Objekt saknas"}</td>
                  <td role="cell" data-label="Hyresgäst" className="px-4 py-3">{tenants || "–"}</td>
                  <td role="cell" data-label="Hyra" className="px-4 py-3 text-right">{formatSek(c.rent)} kr</td>
                  <td role="cell" data-label="Start" className="px-4 py-3">{new Date(c.startDate).toLocaleDateString("sv-SE")}</td>
                  <td role="cell" data-label="Status" className="px-4 py-3"><AdminContractStatus contract={{ ...c, status:c.status }} today={today} />{(detailId || ["SENT_FOR_SIGNING", "PARTIALLY_SIGNED", "SIGNED"].includes(c.status)) && <details className="mt-2"><summary className="min-h-11 cursor-pointer py-3 font-medium text-brand-700">Signering per part</summary><ContractPartySigningStatus parties={c.parties} landlordCountersignedAt={c.landlordCountersignedAt} /></details>}</td>
                  <td role="cell" data-label="Åtgärder" className="px-4 py-3">
                    {canApprove && ["APPROVED", "SENT_FOR_SIGNING", "PARTIALLY_SIGNED", "SIGNED", "RESCINDED", "ACTIVE", "TERMINATED", "ENDED", "ARCHIVED"].includes(c.status) && (
                      <Link href={`/admin/avtal/${c.id}/signering`} className="mb-2 inline-flex min-h-11 items-center text-brand-700 underline">
                        Signeringsunderlag
                      </Link>
                    )}
                    {c.moveIn?.status === "COMPLETED" && (
                      <p className="mb-1 text-xs text-stone-600">Inflyttning slutförd{c.moveIn.actualMoveInDate && <>
                        <br />Inflyttningsdag {c.moveIn.actualMoveInDate}
                        <br />Registrerades {formatStockholmDateTimeInput(c.moveIn.completedAt)?.replace("T", " ")}
                      </>}</p>
                    )}
                    {canUpdate && c.status === "ACTIVE" && ["PENDING", "IN_PROGRESS"].includes(c.moveIn?.status) && (
                      <>
                        <details className="mt-2">
                          <summary className="min-h-11 cursor-pointer py-3 font-medium text-brand-700">{c.moveIn.scheduledAt ? "Ändra bekräftad inflyttningstid" : "Bekräfta inflyttningstid"}</summary>
                          <ReviewedDraftForm key={c.moveIn.id} revision={c.moveIn.updatedAt}
                            current={[formatStockholmDateTimeInput(c.moveIn.scheduledAt), c.moveIn.meetingPlace, c.moveIn.nextStep].filter(Boolean).join(" · ") || "Ej bokad"}
                            action={confirmMoveInPlanAction} submitLabel="Bekräfta och visa på Mina sidor" className="space-y-2">
                            <input type="hidden" name="id" value={c.moveIn.id} />
                            <input type="hidden" name="expectedUpdatedAt" value={c.moveIn.updatedAt} />
                            <label className="block"><span className="label">Tid i svensk tid</span><input className="input" type="datetime-local" name="scheduledAt" defaultValue={formatStockholmDateTimeInput(c.moveIn.scheduledAt)} required /></label>
                            <label className="block"><span className="label">Mötesplats</span><input className="input" name="meetingPlace" defaultValue={c.moveIn.meetingPlace ?? ""} maxLength={200} required /></label>
                            <label className="block"><span className="label">Nästa steg för hyresgästen</span><textarea className="input" name="nextStep" defaultValue={c.moveIn.nextStep ?? ""} rows={2} maxLength={500} required /></label>
                          </ReviewedDraftForm>
                        </details>
                        <MoveChecklistForm id={c.moveIn.id} intent="move_in" version={c.version}
                          earlyMoveInDate={c.startDate.slice(0, 10) > today ? c.startDate.slice(0, 10) : undefined} />
                      </>
                    )}
                    {canUpdate && (
                      <div className="flex flex-wrap gap-1.5">
                        {(contractTransitions[c.status] ?? [])
                          .filter((next) => (
                            next === "ACTIVE" ? c.status === "SIGNED" && canApprove && Boolean(c.landlordCountersignedAt)
                            : !["SENT_FOR_SIGNING", "PARTIALLY_SIGNED", "SIGNED", "TERMINATED", "ENDED", "RESCINDED"].includes(next)
                          ))
                          .map((next) => (
                            <ActionForm key={next} action={changeContractStatusFormAction} submitLabel={contractStatusText(next)} submitClassName="btn-secondary" className="space-y-2">
                              <input type="hidden" name="contractId" value={c.id} />
                              <input type="hidden" name="expectedStatus" value={c.status} />
                              <input type="hidden" name="toStatus" value={next} />
                              {next === "ACTIVE" && (
                                <input
                                  type="hidden"
                                  name="idempotencyKey"
                                  value={`contract-activate:${c.id}:${c.version}`}
                                />
                              )}
                              {["ACTIVE", "ARCHIVED"].includes(next) && <label className="flex min-h-11 items-start gap-2 text-xs"><input type="checkbox" name="confirm" value="1" required className="mt-1 h-5 w-5 shrink-0" />Jag bekräftar ändringen till {contractStatusText(next).toLowerCase()}.</label>}
                            </ActionForm>
                          ))}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <AdminPagination pageSize={pageSize} page={detailId ? 1 : page} total={total} query={{ ...(detailId ? { avtal: detailId } : {}), ...(status ? { status } : {}), ...(personId ? { person: personId } : {}) }} />
    </div>
  );
}
