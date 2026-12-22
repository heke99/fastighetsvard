"use client";
import { useState } from "react";
import { updateInterest } from "./actions";

type Props = {
  id: string;
  initialStatus: string;
  version: string;
  initialNote: string;
  labels: Record<string,string>;
};

export function InterestEditor({ id, initialStatus, initialNote, version, labels }: Props) {
  // A refresh may replace server props. The draft must stay paired with its original version.
  const [base, setBase] = useState(version);
  const [note, setNote] = useState(initialNote);
  const [status, setStatus] = useState(initialStatus);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Awaited<ReturnType<typeof updateInterest>>>();
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || result?.result === "conflict") return;
    const form = new FormData(event.currentTarget);
    setPending(true);
    try {
      const response = await updateInterest(form);
      if (response.result === "saved") setBase(response.version);
      setResult(response);
    } catch {
      setResult({ result: "error" });
    } finally {
      setPending(false);
    }
  }
  return <form onSubmit={submit} method="post" className="space-y-3 border-t pt-3">
    <input type="hidden" name="id" value={id}/>
    <input type="hidden" name="version" value={base}/>
    <fieldset disabled={pending} className="space-y-3">
      <label className="label" htmlFor={"status-"+id}>Handläggning</label>
      <select id={"status-"+id} name="status" className="input" value={status} onChange={event => {
        setStatus(event.target.value);
        if (result?.result !== "conflict") setResult(undefined);
      }}>{Object.entries(labels).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>
      <label className="label" htmlFor={"note-"+id}>Intern anteckning</label>
      <textarea id={"note-"+id} name="note" maxLength={4000} value={note} className="input" onChange={event => {
        setNote(event.target.value);
        if (result?.result !== "conflict") setResult(undefined);
      }}/>
      {result?.result === "conflict" && <div role="alert" className="space-y-2 rounded-lg bg-amber-50 p-4">
        <p>En annan handläggare har ändrat posten. Ditt utkast finns kvar ovan.</p>
        <p>Senast sparat · {labels[result.latest.status]}</p>
        <p className="whitespace-pre-wrap">{result.latest.note || "Ingen anteckning"}</p>
        <button type="button" className="btn-secondary" onClick={()=>{
          setBase(result.latest.updatedAt);
          setResult(undefined);
        }}>Fortsätt redigera mitt utkast mot den nya versionen</button>
        <button type="button" className="btn-secondary" onClick={()=>{
          setBase(result.latest.updatedAt);
          setStatus(result.latest.status);
          setNote(result.latest.note ?? "");
          setResult(undefined);
        }}>Ersätt mitt utkast med sparad version</button>
      </div>}
      {result?.result === "saved" && <p role="status">Ändringen sparades.</p>}
      {(result?.result === "error" || result?.result === "invalid") && <p role="alert">Det gick inte att bekräfta ändringen. Kontrollera uppgifterna innan du försöker igen.</p>}
      <button type="submit" className="btn-primary" disabled={result?.result === "conflict"}>{pending ? "Sparar …" : "Spara"}</button>
    </fieldset>
  </form>;
}
