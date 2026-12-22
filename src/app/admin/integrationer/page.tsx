import { AdminSectionHeading } from "@/components/admin/AdminSectionHeading";
import { QueryForm } from "@/components/QueryForm";
import { ConnectionCreateForm } from "./ConnectionCreateForm";
import { SYNC_JOB_LABELS, SYNC_STATUS_LABELS, integrationFailureHelp } from "@/lib/integration-feedback";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { AdminPagination, parseAdminPage, parseAdminPageSize } from "@/components/admin/AdminPagination";
import { redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { ActionForm } from "@/components/admin/ActionForm";
import {
  runSyncAction,
  resumeIntegrationSyncAction,
  resolveReviewItemAction,
} from "../actions";
import { listAdminIntegrations } from "@/lib/repositories/admin-records";
import { ReviewMatchFields } from "./ReviewMatchFields";
import { restrictCustomerReviewForDisplay } from "@/lib/integrations/sync";

export const metadata = { title: "Admin – Integrationer" };

export default async function AdminIntegrationsPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId || !hasPermission(user.permissions, "integrations", "read")) {
    redirect("/admin");
  }

  const query = await searchParams;
  const pageSize = parseAdminPageSize(query.sidstorlek);
  const pages = {persons:parseAdminPage(query.persons,pageSize),connections:parseAdminPage(query.connections,pageSize),jobs:parseAdminPage(query.jobs,pageSize),reviews:parseAdminPage(query.reviews,pageSize)};
  const personSearch = typeof query.person === "string" ? query.person.trim().slice(0,100) : "";
  const failedOnly = query.jobbstatus === "failed";
  const pageQuery = {persons:String(pages.persons),sidstorlek:String(pageSize),connections:String(pages.connections),jobs:String(pages.jobs),reviews:String(pages.reviews),...(personSearch?{person:personSearch}:{}),...(failedOnly ? {jobbstatus:"failed"} : {})};
  const { connections, syncJobs, reviewItems, persons, totals } =
    await listAdminIntegrations(user.organizationId,pages,personSearch,failedOnly,pageSize);

  // Protection may have changed since the review was queued.
  const restrictedReviewIds = new Set((await Promise.all(reviewItems.map(async item => {
    if (item.entityType !== "customer") return null;
    try {
      return await restrictCustomerReviewForDisplay(user.organizationId!, {
        entityType: item.entityType,
        externalSystem: item.externalSystem,
        externalId: item.externalId,
        payload: item.payload,
      }) ? item.id : null;
    } catch {
      // Fail closed rather than exposing legacy customer contact data.
      return item.id;
    }
  }))).filter(Boolean));

  const canUpdate = hasPermission(user.permissions, "integrations", "update");
  const canCreate = hasPermission(user.permissions, "integrations", "create");

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-stone-900">Integrationer & synkronisering</h1>

      {/* Anslutningar */}
      <section aria-labelledby="anslutningar" className="card p-5">
        <AdminSectionHeading id="anslutningar">Bokföringsanslutningar</AdminSectionHeading>
        {connections.length === 0 ? (
          <p className="mt-2 text-sm text-stone-500">Inga anslutningar konfigurerade.</p>
        ) : (
          <ul className="mt-3 divide-y divide-stone-100">
            {connections.map((c) => (
              <li key={c.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 py-3 [overflow-wrap:anywhere]">
                <div className="min-w-0">
                  <p className="font-medium text-stone-900">
                    {c.name} <span className="badge ml-1 bg-stone-100 text-stone-600">{c.provider}</span>
                    {!c.isActive && <span className="badge ml-1 bg-red-100 text-red-800">Inaktiv</span>}
                  </p>
                  <p className="text-xs text-stone-600">
                    Senast lyckad synk: {c.lastSyncAt ? formatViewingDateTime(c.lastSyncAt) : "aldrig"} ·
                    Webhook-adress: <code className="rounded bg-stone-100 px-1">/api/webhooks/accounting/{c.provider}</code>
                  </p>
                </div>
                {canUpdate && c.isActive && (
                  <div className="flex flex-wrap gap-1.5">
                    {(["customers", "invoices", "payments", "full"] as const).map((jobType) => (
                      <ActionForm key={jobType} action={runSyncAction} submitLabel={`Synka ${SYNC_JOB_LABELS[jobType].toLocaleLowerCase("sv-SE")}`} submitClassName="btn-secondary" className="space-y-2">
                        <input type="hidden" name="connectionId" value={c.id} />
                        <input type="hidden" name="jobType" value={jobType} />
                      </ActionForm>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <AdminPagination page={pages.connections} total={totals.connections} query={pageQuery} pageSize={pageSize} parameter="connections" />
        {canCreate && (
          <details className="mt-4">
            <summary className="cursor-pointer text-sm font-semibold text-brand-700">Ny anslutning</summary>
            <div className="mt-3">
              <ConnectionCreateForm />
            </div>
          </details>
        )}
      </section>

      {/* Granskningskö */}
      <section aria-labelledby="granskning" className="card p-5">
        <AdminSectionHeading id="granskning">
          Granskningskö{" "}
          {totals.reviews > 0 && (
            <span className="badge ml-1 bg-red-100 text-red-800">{totals.reviews} väntar</span>
          )}
        </AdminSectionHeading>
        <p className="mt-1 text-sm text-stone-500">
          Poster från synk och webhooks som behöver granskas. Kontrollera orsaken,
          rätta underlaget och kör om, eller avvisa posten.
        </p>
        {canUpdate && <QueryForm className="my-3 flex flex-wrap items-end gap-2">
          {failedOnly && <input type="hidden" name="jobbstatus" value="failed" />}
          <input type="hidden" name="sidstorlek" value={pageSize}/><input type="hidden" name="connections" value={pages.connections}/><input type="hidden" name="jobs" value={pages.jobs}/><input type="hidden" name="reviews" value={pages.reviews}/>
          <div><label htmlFor="person-search" className="label">Sök person för matchning</label><input id="person-search" name="person" defaultValue={personSearch} maxLength={100} placeholder="Namn, kund-ID, telefon eller e-post" className="input"/></div>
          <button type="submit" className="btn-secondary">Sök</button>
          <p className="w-full text-xs text-stone-600">{persons.length} av {totals.persons} personer visas. Förfina sökningen om rätt person saknas.</p>
        </QueryForm>}
        {canUpdate && totals.persons > pageSize && <section aria-label="Personer för matchning">
          <AdminPagination page={pages.persons} total={totals.persons} query={pageQuery} pageSize={pageSize} parameter="persons" />
        </section>}
        {reviewItems.length === 0 ? (
          <p className="mt-3 text-sm text-stone-500">{totals.reviews === 0 ? "Kön är tom – allt är matchat." : "Inga ärenden att granska på den här sidan."}</p>
        ) : (
          <ul className="mt-3 divide-y divide-stone-100">
            {reviewItems.map((item) => (
              <li key={item.id} className="py-4">
                <p className="text-sm font-medium text-stone-900">
                  {item.entityType} · {restrictedReviewIds.has(item.id) ? "Skyddad referens" : `${item.externalSystem}:${item.externalId}`}
                </p>
                {restrictedReviewIds.has(item.id) ? (
                  <p className="text-sm text-stone-600">Kunduppgifterna kan inte visas eftersom identiteten är skyddad eller inte kunde kontrolleras.</p>
                ) : (
                  <>
                    <p className="text-sm text-stone-600">{item.reason}</p>
                    <pre className="mt-2 max-h-32 overflow-auto rounded bg-stone-50 p-2 text-xs text-stone-600">
                      {JSON.stringify(item.payload, null, 2)}
                    </pre>
                  </>
                )}
                {canUpdate && (
                  <div className="mt-2 grid gap-3 sm:grid-cols-2">
                    {!restrictedReviewIds.has(item.id) && <ActionForm action={resolveReviewItemAction} submitLabel={["payment","contract"].includes(item.entityType)?"Kör om":"Matcha och kör om"} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="reviewItemId" value={item.id} />
                      <input type="hidden" name="expectedUpdatedAt" value={item.updatedAt} />
                      <ReviewMatchFields
                        key={JSON.stringify([item.id,item.updatedAt,personSearch,pages.persons,pageSize])}
                        reviewId={item.id}
                        entityType={item.entityType}
                        invoiceId={typeof item.payload?.externalInvoiceId === "string" ? item.payload.externalInvoiceId : undefined}
                        persons={persons}
                      />
                    </ActionForm>}
                    <ActionForm action={resolveReviewItemAction} submitLabel="Avvisa posten" className="flex items-end gap-2">
                      <input type="hidden" name="reviewItemId" value={item.id} />
                      <input type="hidden" name="expectedUpdatedAt" value={item.updatedAt} />
                      <input type="hidden" name="reject" value="1" />
                      <div className="flex-1">
                        <label htmlFor={`note-${item.id}`} className="label">Anteckning</label>
                        <input id={`note-${item.id}`} name="note" className="input" />
                      </div>
                    </ActionForm>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <AdminPagination page={pages.reviews} total={totals.reviews} query={pageQuery} pageSize={pageSize} parameter="reviews" />
      </section>

      {/* Synklogg */}
      <section aria-labelledby="synklogg" className="card overflow-x-auto p-5">
        <AdminSectionHeading id="synklogg">Synkjobb</AdminSectionHeading>
        <nav aria-label="Filtrera synkjobb" className="mt-3 flex flex-wrap gap-2"><Link href={`?${new URLSearchParams({...pageQuery,jobbstatus:"",jobs:"1"})}#synklogg`} aria-current={!failedOnly ? "page" : undefined} className={!failedOnly ? "btn-primary" : "btn-secondary"}>Alla jobb</Link><Link href={`?${new URLSearchParams({...pageQuery,jobbstatus:"failed",jobs:"1"})}#synklogg`} aria-current={failedOnly ? "page" : undefined} className={failedOnly ? "btn-primary" : "btn-secondary"}>Misslyckade</Link></nav>
        <table className="mt-3 w-full min-w-[720px] text-sm">
          <caption className="sr-only">Synkjobb</caption>
          <thead>
            <tr className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
              <th scope="col" className="py-2 pr-4">Startad</th>
              <th scope="col" className="py-2 pr-4">Anslutning</th>
              <th scope="col" className="py-2 pr-4">Typ</th>
              <th scope="col" className="py-2 pr-4">Status</th>
              <th scope="col" className="py-2 pr-4 text-right">Poster</th>
              <th scope="col" className="py-2 pr-4 text-right">Skapade</th>
              <th scope="col" className="py-2 pr-4 text-right">Uppdaterade</th>
              <th scope="col" className="py-2 text-right">Fel</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {syncJobs.length === 0 && (
              <tr><td colSpan={8} className="py-6 text-center text-stone-500">Ingen synkronisering har körts ännu.</td></tr>
            )}
            {syncJobs.map((job) => (
              <tr key={job.id}>
                <td className="py-2 pr-4">{job.startedAt ? formatViewingDateTime(job.startedAt) : "–"}</td>
                <td className="py-2 pr-4">{job.connection?.name ?? "Tidigare anslutning"}</td>
                <td className="py-2 pr-4">{SYNC_JOB_LABELS[job.jobType] ?? job.jobType}</td>
                <td className="py-2 pr-4">
                  <span className={`badge ${job.status === "COMPLETED" ? "bg-brand-100 text-brand-800" : job.status === "FAILED" ? "bg-red-100 text-red-800" : "bg-accent-500/20 text-accent-600"}`}>
                    {SYNC_STATUS_LABELS[job.status] ?? job.status}
                  </span>
                  {integrationFailureHelp(job.status,job.error) && <p className="mt-2 max-w-md text-xs text-red-700">{integrationFailureHelp(job.status,job.error)}</p>}{job.error && <details className="mt-2 text-xs"><summary className="min-h-11 cursor-pointer py-2">Teknisk felbeskrivning</summary><p className="max-w-md whitespace-pre-wrap [overflow-wrap:anywhere]">{job.error}</p></details>}
                  {job.managed && ["PENDING","RUNNING"].includes(job.status) && <p className="mt-2 max-w-md text-xs text-stone-600">{job.itemsProcessed} av {job.itemsTotal} hämtade poster behandlade. Fler poster kan återstå att hämta. Arbetet fortsätter automatiskt.</p>}
                  {job.managed && job.log?.phases && <ul className="mt-2 space-y-1 text-xs text-stone-600">{Object.entries(job.log.phases as Record<string,{state?:string;failures?:number}>).map(([domain,phase]) => <li key={domain}>{SYNC_JOB_LABELS[domain] ?? domain}: {phase.state === "FAILED" ? "hämtningen behöver återupptas" : phase.state === "LOADED" ? "hämtningen klar" : "hämtning pågår"}{phase.failures ? ` (${phase.failures} misslyckade försök)` : ""}</li>)}</ul>}
                  {canUpdate && job.managed && (job.status === "FAILED" || (job.status === "COMPLETED_WITH_ERRORS" && job.itemsFailed > 0)) && <ActionForm action={resumeIntegrationSyncAction} submitLabel="Återuppta kvarvarande poster" submitClassName="btn-secondary" className="mt-3 space-y-2"><input type="hidden" name="jobId" value={job.id}/></ActionForm>}
                </td>
                <td className="py-2 pr-4 text-right">{job.itemsProcessed}</td>
                <td className="py-2 pr-4 text-right">{job.itemsCreated}</td>
                <td className="py-2 pr-4 text-right">{job.itemsUpdated}</td>
                <td className="py-2 text-right">{job.itemsFailed}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <AdminPagination page={pages.jobs} total={totals.jobs} query={pageQuery} pageSize={pageSize} parameter="jobs" />
      </section>
    </div>
  );
}
