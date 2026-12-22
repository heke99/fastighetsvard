"use client";
import { useActionState, useRef, useState } from "react";
import { importContacts, type ContactReceipt } from "./actions";
import { decodeImportFile, MAX_IMPORT_BYTES } from "@/lib/tenant-csv-ui";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";

export function ContactForm() {
  const [csv,setCsv] = useState("");
  const [feedback,setFeedback] = useState("");
  const [reading,setReading] = useState(false);
  const version = useRef(0);
  const [receipt,dispatch,pending] = useActionState(async (prior: ContactReceipt & {version?: number},form: FormData) => {
    const current = version.current;
    try { return {...await importContacts(prior,form),version:current}; }
    catch { return {message:"Svaret uteblev. Granska samma fil igen innan du sparar.",version:current}; }
  },{message:""} as ContactReceipt & {version?: number});
  const result = receipt.version === version.current ? receipt : undefined;
  return <form ref={preserveControlledForm} action={dispatch} className="card space-y-4 p-5">
    <h2 className="text-lg font-semibold">Importera enbart kontakter</h2>
    <p>Inga avtal, roller, konton, inbjudningar eller mejl skapas. Använd UTF-8 och högst 2 000 datarader. Telefon är valfri.</p>
    <code className="block break-all">Förnamn;Efternamn;E-post;Källsystem;Kundnummer;Telefon</code>
    <label className="label">Kontaktfil
      <input type="file" accept=".csv,text/csv" className="input" disabled={pending || reading} onChange={async event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        version.current++;
        setFeedback(""); setCsv("");
        if (!file) return;
        if (file.size>MAX_IMPORT_BYTES) { setFeedback("Filen får vara högst 750 kB."); return; }
        setReading(true);
        try { setCsv(decodeImportFile(await file.arrayBuffer(),"utf-8")); }
        catch { setFeedback("Kontrollera att filen är i UTF-8."); }
        finally { setReading(false); }
      }}/>
    </label>
    {feedback && <p role="alert">{feedback}</p>}
    <label className="label">Kontaktuppgifter i CSV-format
      <textarea className="input font-mono" name="csv" rows={6} disabled={pending || reading} value={csv}
        onChange={event => {version.current++;setFeedback("");setCsv(event.target.value);}}/>
    </label>
    {result && <p className="break-words" role="status">{result.message}</p>}
    {result?.proof && <><input type="hidden" name="decision" value={result.decision}/><input type="hidden" name="proof" value={result.proof}/></>}
    {!result?.saved && <button type="submit" className="btn-primary" disabled={pending || reading || !csv.trim()} name="intent" value={result?.proof ? "save" : "preview"}>
      {pending ? "Arbetar …" : result?.proof ? "Bekräfta och spara kontakter" : "Granska kontakter"}
    </button>}
  </form>;
}
