"use client";

import { useActionState, useMemo, useState } from "react";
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
    catch { return { status: "error", message: "Svaret kunde inte bekräftas. Innehållet finns kvar. Försök igen; redan importerade rader kontrolleras på nytt." }; }
  };
}

function ResultTable({ results }: { results: RowResult[] }) {
  return (
    <div className="max-h-80 overflow-y-auto rounded-lg border border-stone-200">
      <table className="admin-responsive-table w-full text-sm">
        <thead className="sticky top-0 bg-stone-50">
          <tr className="text-left text-xs uppercase tracking-wide text-stone-500">
            <th scope="col" className="px-3 py-2">Rad</th>
            <th scope="col" className="px-3 py-2">Status</th>
            <th scope="col" className="px-3 py-2">Meddelande</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {results.map((r) => (
            <tr key={r.row}>
              <td data-label="Datarad" className="px-3 py-1.5">{r.row}</td>
              <td data-label="Status" className="px-3 py-1.5">
                <span
                  className={`badge ${
                    r.status === "created"
                      ? "bg-brand-100 text-brand-800"
                      : r.status === "skipped"
                        ? "bg-accent-500/20 text-accent-600"
                        : "bg-red-100 text-red-800"
                  }`}
                >
                  {r.status === "created" ? "OK" : r.status === "skipped" ? "Hoppas över" : "Fel"}
                </span>
              </td>
              <td data-label="Meddelande" className="break-words px-3 py-1.5 text-stone-600">{r.message}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ImportWizard() {
  const [sourceText, setSourceText] = useState("");
  const [fileError, setFileError] = useState("");
  const [manualMapping, setManualMapping] = useState<Record<string, string>>({});
  const source = useMemo(() => parseImportSource(sourceText), [sourceText]);
  const mapping = Object.fromEntries(TENANT_IMPORT_FIELDS.map(([key]) => [key, Object.hasOwn(manualMapping,key) ? manualMapping[key] : source.headers.includes(key) ? key : ""]));
  const mapped = source.headers.length ? mapImportSource(source, mapping) : { csv: "", error: undefined };
  const csv = mapped.csv;
  function setSource(value: string) { setSourceText(value); setManualMapping({}); setFileError(""); }
  const [previewState, previewAction, previewPending] = useActionState(recover(previewImportAction), initialState);
  const [runState, runAction, runPending] = useActionState(recover(runImportAction), initialState);

  const previewCsv = typeof previewState.data?.csv === "string" ? previewState.data.csv : "";
  const previewProof = typeof previewState.data?.previewProof === "string" ? previewState.data.previewProof : "";
  const previewResults = (previewState.data?.results as RowResult[] | undefined) ?? [];
  const runResults = (runState.data?.results as RowResult[] | undefined) ?? [];
  const previewStale = previewState.status === "success" && previewCsv !== csv;
  const previewOk = previewState.status === "success" && Boolean(previewProof) && !previewStale && !previewPending;
  const currentRunStatus = runState.data?.previewProof === previewProof ? runState.status : "idle";

  return (
    <div className="space-y-5"><UnsavedChangesGuard dirty={Boolean(sourceText.trim()) && currentRunStatus !== "success"} busy={previewPending || runPending}/>
      <form ref={preserveControlledForm} action={previewAction} className="card space-y-4 p-5" noValidate aria-busy={previewPending || runPending}>
        <h2 className="text-lg font-semibold">1. Välj fil och koppla kolumner</h2>
        <div className="flex flex-wrap items-end gap-3"><div className="min-w-0 flex-1"><label htmlFor="csv-file" className="label">CSV-fil (högst 750 kB)</label><input id="csv-file" type="file" accept=".csv,text/csv" disabled={previewPending || runPending} className="input" onChange={async event => {
          const file = event.target.files?.[0]; if (!file) return;
          if (file.size > MAX_IMPORT_BYTES) { setFileError("Filen är för stor. Dela upp den i filer mindre än 750 kB."); return; }
          try { setSource(await file.text()); } catch { setFileError("Filen kunde inte läsas. Välj den igen."); }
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
            disabled={previewPending || runPending}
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
        {source.headers.length > 0 && <fieldset disabled={previewPending || runPending} className="grid gap-3 sm:grid-cols-2"><legend className="mb-2 font-semibold">Koppla dina kolumner ({source.rows.length} datarader)</legend>{TENANT_IMPORT_FIELDS.map(([key,label,required]) => <div key={key}><label htmlFor={`map-${key}`} className="label">{label}{required ? " (obligatoriskt)" : ""}</label><select id={`map-${key}`} className="input" value={mapping[key]} onChange={event => setManualMapping(current => ({ ...current, [key]: event.target.value }))}><option value="">{required ? "Välj kolumn …" : "Importera inte detta fält"}</option>{source.headers.map(header => <option key={header} value={header}>{header}</option>)}</select></div>)}</fieldset>}
        {mapped.error && <p role="status" className="text-sm text-stone-700">{mapped.error}</p>}
        {previewState.status === "error" && (
          <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-800">
            {previewState.message}
          </div>
        )}
        <button type="submit" disabled={previewPending || runPending || !csv.trim()} className="btn-secondary">
          {previewPending ? "Granskar …" : "2. Förhandsgranska"}
        </button>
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

      {previewOk && (
        <form ref={preserveControlledForm} action={runAction} className="card space-y-4 p-5" noValidate aria-busy={runPending}>
          <input type="hidden" name="csv" value={previewCsv} />
          <input type="hidden" name="previewProof" value={previewProof} />
          <p className="text-sm text-stone-600">
            Kör importen för raderna ovan. Rader med fel hoppas över och redovisas i
            felrapporten – övriga skapas. Varje rad importeras transaktionssäkert.
          </p>
          <SessionRecoveryNotice message={runState.message}/>
          {currentRunStatus === "error" && (
            <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-800">
              {runState.message}
            </div>
          )}
          {currentRunStatus === "success" && (
            <>
              <div role="status" className="rounded-lg bg-brand-50 p-3 text-sm font-medium text-brand-800">
                {runState.message}
              </div>
              <ResultTable results={runResults} />{runResults.some(row => row.status === "error") && <button type="button" className="btn-secondary" onClick={() => downloadCsv(importErrorCsv(previewCsv,runResults), "import-felrapport.csv")}>Ladda ner felaktiga rader</button>}
            </>
          )}
          {currentRunStatus !== "success" && (
            <button type="submit" disabled={previewPending || runPending} className="btn-primary">
              {runPending ? "Importerar …" : "3. Kör import"}
            </button>
          )}
        </form>
      )}
    </div>
  );
}
