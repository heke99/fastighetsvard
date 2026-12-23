import Link from "next/link";
import { ContactForm } from "./kontakter/ContactForm";
import { contactImportAllowed } from "@/lib/import-switches";
import { AdminPagination, parseAdminPage, parseAdminPageSize } from "@/components/admin/AdminPagination";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { ImportInteractive } from "./ImportInteractive";
import { tenantImportJobCommand } from "@/lib/repositories/tenant-import-records";
import { tenantImportFinishLabel } from "@/lib/tenant-import-progress";
import { listAdminImportJobs } from "@/lib/repositories/admin-records";

export const metadata = { title: "Admin – Import av hyresgäster" };

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ jobb?: string; sida?: string; sidstorlek?: string; status?: string }> }) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId || !hasPermission(user.permissions, "imports", "create")) {
    redirect("/admin");
  }

  const params = await searchParams;
  const selectedId = params.jobb;
  const canReadPersons = hasPermission(user.permissions, "persons", "read");
  const contacts = contactImportAllowed(user.permissions);
  const size = parseAdminPageSize(params.sidstorlek);
  const page = parseAdminPage(params.sida,size);
  const labels = { RUNNING: "Pågående inklusive pausade", PAUSED: "Pausade", COMPLETED: "Slutförda", COMPLETED_WITH_ERRORS: "Slutförda med fel", FAILED: "Avbrutna" };
  const status = params.status && Object.hasOwn(labels,params.status) ? params.status : "";
  const [{ items: recentJobs, total }, { selectedJob, jobReadFailed }] = await Promise.all([
    listAdminImportJobs(user.organizationId, "tenants", status, (page - 1) * size, size),
    selectedId
      ? tenantImportJobCommand({ organizationId: user.organizationId, actorUserId: user.id, command: "read", jobId: selectedId })
          .then(selectedJob => ({ selectedJob, jobReadFailed: false }))
          .catch(() => ({ selectedJob: undefined, jobReadFailed: true }))
      : { selectedJob: undefined, jobReadFailed: false },
  ]);

  return (
    <div className="max-w-4xl space-y-6">
      <nav aria-label="Brödsmulor" className="text-sm text-stone-500">
        <Link href={canReadPersons ? "/admin/hyresgaster" : "/admin"} className="hover:text-brand-700">← {canReadPersons ? "Hyresgäster" : "Översikt"}</Link>
      </nav>
      <header>
        <h1 className="text-2xl font-bold text-stone-900">Importera befintliga hyresgäster</h1>
        <p className="mt-1 text-stone-600">
          Välj en CSV-fil eller klistra in innehåll, koppla kolumnerna och granska före import.
          Obligatoriska kolumner: <code className="rounded bg-stone-100 px-1">firstName</code>,{" "}
          <code className="rounded bg-stone-100 px-1">lastName</code>,{" "}
          <code className="rounded bg-stone-100 px-1">unitNumber</code>,{" "}
          <code className="rounded bg-stone-100 px-1">contractStartDate</code>,{" "}
          <code className="rounded bg-stone-100 px-1">rent</code>. Valfria:{" "}
          <code className="rounded bg-stone-100 px-1">email</code>,{" "}
          <code className="rounded bg-stone-100 px-1">phone</code>,{" "}
          <code className="rounded bg-stone-100 px-1">personalNumber</code>,{" "}
          <code className="rounded bg-stone-100 px-1">contractNumber</code>,{" "}
          <code className="rounded bg-stone-100 px-1">externalCustomerId</code>,{" "}
          <code className="rounded bg-stone-100 px-1">externalSystem</code>, <code className="rounded bg-stone-100 px-1">propertyId</code>.
        </p>
        <p className="mt-2 text-sm text-stone-500">
          Om objektsnumret finns på flera fastigheter måste du ange <code>propertyId</code> på varje berörd rad.
          Kopiera fastighets-ID från rätt objektkort och granska filen igen.
        </p>
        <p className="mt-2 text-sm text-stone-500">
          Importen kör alltid dubblettkontroll (e-post och personnummer), hoppar över
          objekt med befintliga avtal och kan köras om säkert – redan importerade
          rader hoppas över.
        </p>
      </header>

      {contacts && !selectedId && <details className="card p-3"><summary className="cursor-pointer font-semibold">Enbart kontakter</summary><ContactForm /></details>}
      {process.env.FADDEBO_CONTRACT_IMPORT_PAUSED === "true" && <p role="status">Avtalsimporten är pausad. Sparade jobb kan läsas och avslutas.</p>}
      {jobReadFailed && selectedId ? (
        <div className="space-y-3">
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">Det sparade importjobbet kunde inte hämtas. Kontrollera din behörighet och försök igen.</p>
          <a className="btn-secondary" href={`/admin/hyresgaster/import?jobb=${encodeURIComponent(selectedId)}`}>Läs in importjobbet igen</a>
        </div>
      ) : <ImportInteractive canReadPersons={canReadPersons} selectedJob={selectedJob} />}

      {(recentJobs.length > 0 || status || page > 1) && (
        <section aria-labelledby="importlogg" className="card p-5">
          <h2 id="importlogg" className="font-semibold text-stone-900">Importlogg</h2>
          <form className="my-3 flex flex-wrap items-end gap-2">
            {selectedId && <input type="hidden" name="jobb" value={selectedId} />}
            <input type="hidden" name="sidstorlek" value={size} />
            <label className="label">Jobbstatus<select className="input" name="status" defaultValue={status}>
              <option value="">Alla jobb</option>
              {Object.entries(labels).map(([value,label]) => <option value={value} key={value}>{label}</option>)}
            </select></label>
            <button type="submit" className="btn-secondary">Filtrera logg</button>
          </form>
          {!recentJobs.length && <p>Inga jobb att visa på sidan.</p>}
          <table className="admin-responsive-table mt-3 w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
                <th scope="col" className="py-2 pr-4">Datum</th>
                <th scope="col" className="py-2 pr-4">Status</th>
                <th scope="col" className="py-2 pr-4 text-right">Rader</th>
                <th scope="col" className="py-2 pr-4 text-right">Skapade</th>
                <th scope="col" className="py-2 pr-4 text-right">Överhoppade</th>
                <th scope="col" className="py-2 pr-4 text-right">Fel</th>
                <th scope="col" className="py-2 text-right">Obehandlade</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {recentJobs.map((job) => (
                <tr key={job.id}>
                  <td data-label="Datum" className="py-2 pr-4">{new Date(job.createdAt).toLocaleString("sv-SE")}</td>
                  <td data-label="Status" className="py-2 pr-4">
                    <span className={`badge ${job.status === "COMPLETED" ? "bg-brand-100 text-brand-800" : job.status === "FAILED" ? "bg-red-100 text-red-800" : "bg-accent-500/20 text-accent-600"}`}>
                      {({ COMPLETED: "Slutförd", COMPLETED_WITH_ERRORS: "Slutförd med fel", FAILED: tenantImportFinishLabel(job.finishReason), RUNNING: job.pausedAt ? "Pausad" : "Kan fortsättas", PREVIEW: "Förhandsgranskning", ROLLED_BACK: "Återställd" } as Record<string,string>)[job.status] ?? "Okänd status"}
                    </span>
                    {job.sourceHash && <Link className="ml-2 underline" href={`/admin/hyresgaster/import?jobb=${encodeURIComponent(job.id)}&status=${status}&sida=${page}&sidstorlek=${size}`}>{job.status === "RUNNING" ? "Fortsätt importen" : "Visa resultat"}</Link>}
                  </td>
                  <td data-label="Rader" className="py-2 pr-4 text-right">{job.totalRows}</td>
                  <td data-label="Skapade" className="py-2 pr-4 text-right">{job.successRows}</td>
                  <td data-label="Överhoppade" className="py-2 pr-4 text-right">{job.skippedRows}</td>
                  <td data-label="Fel" className="py-2 pr-4 text-right">{job.errorRows}</td>
                  <td data-label="Obehandlade" className="py-2 text-right">{Math.max(0, job.totalRows - job.successRows - job.skippedRows - job.errorRows)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <AdminPagination page={page} total={total} pageSize={size} query={{status,...(selectedId ? {jobb:selectedId} : {})}} />
        </section>
      )}
    </div>
  );
}
