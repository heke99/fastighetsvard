"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { runImportAction, type AdminFormState } from "../../actions";
import { importErrorCsvParts } from "@/lib/tenant-csv-ui";
import { tenantImportMessage, type ImportRowResult, type TenantImportProgress } from "@/lib/tenant-import-progress";

export function ImportResultTable({ results }: { results: ImportRowResult[] }) {
  return <div className="max-h-80 overflow-y-auto rounded-lg border border-stone-200"><table className="admin-responsive-table w-full text-sm">
    <thead className="sticky top-0 bg-stone-50"><tr className="text-left text-xs uppercase tracking-wide text-stone-500"><th scope="col" className="px-3 py-2">Rad</th><th scope="col" className="px-3 py-2">Status</th><th scope="col" className="px-3 py-2">Meddelande</th></tr></thead>
    <tbody className="divide-y divide-stone-100">{results.map(row => <tr key={row.row}>
      <td data-label="Datarad" className="px-3 py-1.5">{row.row}</td>
      <td data-label="Status" className="px-3 py-1.5"><span className={`badge ${row.status === "created" ? "bg-brand-100 text-brand-800" : row.status === "skipped" ? "bg-accent-500/20 text-accent-600" : "bg-red-100 text-red-800"}`}>{row.status === "created" ? "OK" : row.status === "skipped" ? "Hoppas över" : "Fel"}</span></td>
      <td data-label="Meddelande" className="break-words px-3 py-1.5 text-stone-600">{row.message}{row.personId && row.message.includes("E-post behöver bekräftas") && <a className="ml-2 underline" href={`/admin/hyresgaster/${encodeURIComponent(row.personId)}#konto`}>Kontrollera kontaktadress</a>}</td>
    </tr>)}</tbody>
  </table></div>;
}

async function recover(previous: AdminFormState, form: FormData): Promise<AdminFormState> {
  try { return await runImportAction(previous, form); }
  catch { return { status: "error", message: "Svaret kunde inte bekräftas. Fortsätt för att hämta det sparade resultatet och återuppta importen.", data: previous.data }; }
}

export function CorrectionFiles({csv, results, label}: {csv: string; results: ImportRowResult[]; label: string}) {
  const parts = importErrorCsvParts(csv, results);
  return <>{parts.map((part,index) => {
    const suffix = parts.length > 1 ? `-${index+1}` : "";
    return <button type="button" key={index} className="btn-secondary" onClick={() => {
      const url = URL.createObjectURL(new Blob([part], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `import-felrapport${suffix}.csv`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }}>{label}{suffix && ` · del ${index+1} av ${parts.length}`}</button>;
  })}</>;
}

export function ImportJobProgress({ initialJob, autoStart = false, sourceCsv = "" }: {
  initialJob: TenantImportProgress;
  autoStart?: boolean;
  sourceCsv?: string;
}) {
  const [state, dispatch, pending] = useActionState(recover, {
    status: "success", message: tenantImportMessage(initialJob), data: { job: initialJob },
  } satisfies AdminFormState);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [automatic, setAutomatic] = useState(autoStart);
  const job = state.data?.job as TenantImportProgress ?? initialJob;

  function command(operation = "batch") {
    const form = new FormData();
    form.set("jobId", job.id);
    form.set("expectedOffset", String(job.processedRows));
    form.set("command", operation);
    startTransition(() => dispatch(form));
  }

  useEffect(() => {
    if (!hydrated || !automatic || pending || job.complete || state.status === "error") return;
    const timer = window.setTimeout(() => {
      const form = new FormData();
      form.set("jobId", job.id);
      form.set("expectedOffset", String(job.processedRows));
      startTransition(() => dispatch(form));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [hydrated, automatic, pending, job.id, job.processedRows, job.complete, state.status, dispatch]);

  return <section className="card space-y-4 p-5" aria-label="Importens förlopp" data-import-progress-hydrated={hydrated ? "true" : "false"} aria-busy={pending}>
    <h2 className="text-lg font-semibold">Importens förlopp</h2>
    <p role="status" aria-live="polite" className="text-sm font-medium text-stone-700">{tenantImportMessage(job)}</p>
    <progress aria-label="Behandlade importrader" className="w-full" max={job.totalRows} value={job.processedRows} />
    {state.status === "error" && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-800">{state.message}</p>}
    <ImportResultTable results={job.rowResults} />
    <div className="flex flex-wrap gap-3">
      {!job.complete && !confirmEnd && (!automatic || state.status === "error") && <button type="button" disabled={!hydrated || pending} className="btn-primary" onClick={() => { setAutomatic(true); command(); }}>Fortsätt importen</button>}
      {!job.complete && automatic && state.status !== "error" && <button type="button" className="btn-secondary" onClick={() => setAutomatic(false)}>Pausa efter pågående del</button>}
      {!job.complete && <button type="button" disabled={!hydrated || pending} className="btn-secondary" onClick={() => { setAutomatic(false); setConfirmEnd(true); }}>Avsluta och radera underlaget</button>}
      {!job.complete && confirmEnd && <div className="w-full space-y-2">
        <p role="status">{job.successRows} skapade avtal finns kvar. {job.totalRows-job.processedRows} obehandlade rader tas bort. Du kan inte fortsätta efter radering.</p>
        <button type="button" disabled={pending} className="btn-secondary" onClick={() => { setConfirmEnd(false); command("cancel"); }}>Bekräfta radering av underlaget</button>
        <button type="button" disabled={pending} className="btn-secondary" onClick={() => setConfirmEnd(false)}>Behåll pausad</button>
      </div>}
      {sourceCsv && job.errorRows > 0 && <CorrectionFiles csv={sourceCsv} results={job.rowResults} label="Ladda ner felrapport" />}
      <a className="btn-secondary" href={`/admin/hyresgaster/import?jobb=${encodeURIComponent(job.id)}`}>Visa sparat resultat</a>
    </div>
    {!job.complete && <p className="text-sm text-stone-600">Du kan lämna sidan och fortsätta från importloggen. Källunderlaget sparas i högst sju dagar och raderas när importen avslutas. Redan skapade avtal finns kvar.</p>}
  </section>;
}
