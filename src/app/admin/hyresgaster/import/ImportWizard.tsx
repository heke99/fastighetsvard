"use client";

import { startTransition, useActionState, useEffect, useMemo, useRef, useState } from "react";
import { ImportJobProgress, ImportResultTable as ResultTable } from "./ImportJobProgress";
import type { TenantImportProgress } from "@/lib/tenant-import-progress";
import { reviewImportSourceAction } from "./review-source-action";
import { previewImportAction, runImportAction, type AdminFormState } from "../../actions";

import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";
import { importErrorCsv, mapImportSource, MAX_IMPORT_BYTES, parseImportSource, TENANT_IMPORT_FIELDS, TENANT_IMPORT_TEMPLATE } from "@/lib/tenant-csv-ui";

const initialState: AdminFormState = { status: "idle" };

interface RowResult {
  row: number;
  status: "created" | "skipped" | "error";
  message: string;
}

function downloadCsv(value: string, filename: string) {
  const url = URL.createObjectURL(new Blob([value], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename; anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function recover(action: typeof previewImportAction) {
  return async (previous: AdminFormState, data: FormData): Promise<AdminFormState> => {
    try { return await action(previous, data); }
    catch { return { status: "error", message: "Svaret kunde inte bekräftas. Innehållet finns kvar. Försök igen; det beständiga importjobbet fortsätter från sparade kvittenser." }; }
  };
}

export function ImportWizard({ reviewJob }: { reviewJob?: TenantImportProgress }) {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const [sourceText, setSourceText] = useState("");
  const fileVersion = useRef(0);
  const [reading, setReading] = useState(false);
  const [fileError, setFileError] = useState("");
  const [manualMapping, setManualMapping] = useState<Record<string, string>>({});
  const source = useMemo(() => parseImportSource(sourceText), [sourceText]);
  const mapping = Object.fromEntries(TENANT_IMPORT_FIELDS.map(([key]) => [key, Object.hasOwn(manualMapping,key) ? manualMapping[key] : source.headers.includes(key) ? key : ""]));
  const mapped = source.headers.length ? mapImportSource(source, mapping) : { csv: "", error: undefined };
  const csv = mapped.csv;
  function setSource(value: string) { setSourceText(value); setManualMapping({}); setFileError(""); }
  const [previewState, previewAction, previewPending] = useActionState(async (previous: AdminFormState, data: FormData): Promise<AdminFormState> => {
    const version = fileVersion.current;
    const result = await recover(previewImportAction)(previous, data);
    return { ...result, data: { ...result.data, fileVersion: version } };
  }, initialState);
  const [runState, runAction, runPending] = useActionState(recover(runImportAction), initialState);
  const pendingReview = useRef<{ row: number; csv: string; attempt: string } | null>(null);
  const [reviewState, reviewAction, reviewPending] = useActionState(async (previous: AdminFormState, form: FormData): Promise<AdminFormState> => {
    try {
      const result = await reviewImportSourceAction(previous, form);
      if (result.status === "success") pendingReview.current = null;
      return result.status === "success" ? result : { ...result, data: previous.data };
    } catch {
      return { status: "error", message: "Svaret kunde inte bekräftas. Försök igen med samma rad.", data: previous.data };
    }
  }, initialState);
  const sourceMatches = Boolean(csv && reviewState.data?.csv === csv);
  const reviewedJob = sourceMatches ? reviewState.data?.job as TenantImportProgress | undefined : undefined;
  const lastReviewed = reviewedJob?.rowResults.find(row => row.row === reviewState.data?.reviewedRow);
  const [selectedRow, setSelectedRow] = useState("");
  const skippedRows = reviewedJob?.rowResults.filter(row => row.status === "skipped") ?? [];
  const actionPending = previewPending || runPending || reviewPending;
  const sourcePending = reading || actionPending;

  function reconsiderRow() {
    if (!reviewJob || !reviewedJob || !skippedRows.some(row => String(row.row) === selectedRow)) return;
    const row = Number(selectedRow);
    const previous = pendingReview.current;
    const attempt = previous?.row === row && previous.csv === csv ? previous.attempt : crypto.randomUUID();
    pendingReview.current = { row, csv, attempt };
    const form = new FormData();
    form.set("jobId", reviewJob.id);
    form.set("csv", csv);
    form.set("rowNumber", selectedRow);
    form.set("attempt", attempt);
    startTransition(() => reviewAction(form));
  }

  const previewCsv = typeof previewState.data?.csv === "string" ? previewState.data.csv : "";
  const previewProof = typeof previewState.data?.previewProof === "string" ? previewState.data.previewProof : "";
  const previewResults = (previewState.data?.results as RowResult[] | undefined) ?? [];
  const runJob = runState.data?.job as TenantImportProgress | undefined;
  const previewStale = previewState.status === "success" && (previewCsv !== csv || previewState.data?.fileVersion !== fileVersion.current);
  const previewOk = !reading && !fileError && Boolean(csv) && previewState.status === "success" && Boolean(previewProof) && !previewStale && !previewPending;
  const currentRunStatus = runState.data?.previewProof === previewProof ? runState.status : "idle";

  return (
    <div className="space-y-5" data-import-hydrated={hydrated ? "true" : "false"}><UnsavedChangesGuard dirty={Boolean(sourceText.trim()) && currentRunStatus !== "success" && !reviewJob} busy={sourcePending}/>
      <form ref={preserveControlledForm} action={reviewJob ? reviewAction : previewAction} className="card space-y-4 p-5" noValidate aria-busy={sourcePending}>
        <h2 className="text-lg font-semibold">{reviewJob ? "Återskapa rättningsfil eller ompröva rader" : "1. Välj fil och koppla kolumner"}</h2>
        {reviewJob && <>
          <p className="text-sm text-stone-600">Välj originalfilen igen och koppla kolumnerna som vid importen. Filen används för kontroll och sparas inte på nytt.</p>
          <input type="hidden" name="jobId" value={reviewJob.id} />
        </>}
        <div className="flex flex-wrap items-end gap-3"><div className="min-w-0 flex-1"><label htmlFor="csv-file" className="label">CSV-fil (högst 750 kB)</label><input id="csv-file" type="file" accept=".csv,text/csv" disabled={!hydrated || actionPending} className="input" onChange={async event => {
          const version = ++fileVersion.current;
          setSource("");
          setReading(false);
          const file = event.target.files?.[0]; if (!file) return;
          if (file.size > MAX_IMPORT_BYTES) { setFileError("Filen är för stor. Dela upp den i filer mindre än 750 kB."); return; }
          setReading(true);
          try {
            const text = await file.text();
            if (version === fileVersion.current) setSource(text);
          } catch {
            if (version === fileVersion.current) setFileError("Filen kunde inte läsas. Välj den igen.");
          } finally {
            if (version === fileVersion.current) setReading(false);
          }
        }}/></div><button type="button" className="btn-secondary" onClick={() => downloadCsv(TENANT_IMPORT_TEMPLATE, "mall-hyresgastimport.csv")}>Ladda ner CSV-mall</button></div>
        {fileError && <p role="alert" className="text-sm text-red-800">{fileError}</p>}
        <input type="hidden" name="csv" value={csv}/>

        <div>
          <label htmlFor="csv" className="label">CSV-innehåll</label>
          <textarea
            id="csv"
            rows={8}
            value={sourceText}
            onChange={(e) => setSource(e.target.value)}
            disabled={!hydrated || sourcePending}
            aria-describedby="csv-help"
            className="input font-mono text-sm"
            placeholder="Klistra in CSV med rubrikrad, eller välj en fil ovan."
          />
          <p id="csv-help" className="mt-1.5 text-sm text-stone-600">
            Använd semikolon eller kommatecken mellan kolumner. En hyra kan skrivas som 8 500,50.
            Sätt citattecken runt fält som innehåller kolumnavgränsaren.
          </p>
        </div>
        <SessionRecoveryNotice message={previewState.message}/>
        {source.error && <p role="alert" className="text-sm text-red-800">{source.error}</p>}
        {source.headers.length > 0 && <fieldset disabled={!hydrated || sourcePending} className="grid gap-3 sm:grid-cols-2"><legend className="mb-2 font-semibold">Koppla dina kolumner ({source.rows.length} datarader)</legend>{TENANT_IMPORT_FIELDS.map(([key,label,required]) => <div key={key}><label htmlFor={`map-${key}`} className="label">{label}{required ? " (obligatoriskt)" : ""}</label><select id={`map-${key}`} className="input" value={mapping[key]} onChange={event => setManualMapping(current => ({ ...current, [key]: event.target.value }))}><option value="">{required ? "Välj kolumn …" : "Importera inte detta fält"}</option>{source.headers.map(header => <option key={header} value={header}>{header}</option>)}</select></div>)}</fieldset>}
        {mapped.error && <p role="status" className="text-sm text-stone-700">{mapped.error}</p>}
        {previewState.status === "error" && (
          <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-800">
            {previewState.message}
          </div>
        )}
        <button type="submit" disabled={!hydrated || sourcePending || !csv.trim()} className="btn-secondary">
          {reviewJob ? (reviewPending ? "Kontrollerar …" : "Kontrollera originalfil och mappning") : (previewPending ? "Granskar …" : "2. Förhandsgranska")}
        </button>
        {reviewJob && reviewState.status === "error" && <p role="alert" className="text-sm text-red-800">{reviewState.message}</p>}
        {reviewedJob && <>
          <p role="status" className="text-sm text-stone-700">{reviewedJob.mappedSourceHash ? "Underlaget stämmer med den sparade importen." : "Raduppgifterna stämmer efter normalisering. Använd originalfilens kolumnmappning för att återskapa en äldre rapport."}</p>
          {lastReviewed && <p role="status" className="text-sm text-stone-700">Datarad {lastReviewed.row}. {lastReviewed.message}</p>}
          {reviewedJob.errorRows > 0 && <button type="button" className="btn-secondary" onClick={() => downloadCsv(importErrorCsv(csv, reviewedJob.rowResults), "import-felrapport.csv")}>Ladda ner rättningsfil</button>}
          {(reviewedJob.status === "COMPLETED" || reviewedJob.status === "COMPLETED_WITH_ERRORS") && skippedRows.length > 0 && <div className="space-y-2">
            <label htmlFor="reconsider-import-row" className="label">Överhoppad rad att ompröva</label>
            <select id="reconsider-import-row" className="input" value={skippedRows.some(row => String(row.row) === selectedRow) ? selectedRow : ""} onChange={event => setSelectedRow(event.target.value)} disabled={sourcePending}>
              <option value="">Välj datarad …</option>
              {skippedRows.map(row => <option key={row.row} value={row.row}>Datarad {row.row} · {row.message}</option>)}
            </select>
            <button type="button" className="btn-secondary" disabled={sourcePending || !skippedRows.some(row => String(row.row) === selectedRow)} onClick={reconsiderRow}>Ompröva vald rad</button>
          </div>}
          <ResultTable results={reviewedJob.rowResults} />
        </>}
        {previewStale && (
          <p role="status" className="text-sm font-medium text-stone-700">
            Innehållet har ändrats. Förhandsgranska igen innan du kör importen.
          </p>
        )}
        {previewOk && (
          <>
            <p className="text-sm font-medium text-stone-700">{previewState.message}</p>
            <ResultTable results={previewResults} />{previewResults.some(row => row.status === "error") && <button type="button" className="btn-secondary" onClick={() => downloadCsv(importErrorCsv(previewCsv,previewResults), "import-felrapport.csv")}>Ladda ner felaktiga rader</button>}
          </>
        )}
      </form>

      {previewOk && currentRunStatus !== "success" && (
        <form ref={preserveControlledForm} action={runAction} className="card space-y-4 p-5" noValidate aria-busy={runPending}>
          <input type="hidden" name="csv" value={previewCsv} />
          <input type="hidden" name="previewProof" value={previewProof} />
          <p className="text-sm text-stone-600">
            Kör importen för raderna ovan. Rader med fel hoppas över och redovisas i
            felrapporten – övriga skapas. Importen sparar resultatet i begränsade delar och kan fortsätta efter ett avbrott.
          </p>
          <SessionRecoveryNotice message={runState.message}/>
          {currentRunStatus === "error" && (
            <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-800">
              {runState.message}
            </div>
          )}
          <button type="submit" disabled={!hydrated || sourcePending} className="btn-primary">
            {runPending ? "Importerar …" : "3. Kör import"}
          </button>
        </form>
      )}
      {previewOk && currentRunStatus === "success" && runJob && <ImportJobProgress key={runJob.id} initialJob={runJob} autoStart sourceCsv={previewCsv} />}
    </div>
  );
}
