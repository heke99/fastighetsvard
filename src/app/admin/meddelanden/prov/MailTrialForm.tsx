"use client";

import Link from "next/link";
import { useState } from "react";
import { filterTrial, trialBuildingKey, trialSelection, type TrialDraft, type TrialPerson } from "@/lib/mail-trial";
import { simulateTrial } from "./actions";

export function MailTrialForm({ rows, person, audienceKey, queueEnabled }: { audienceKey: string; queueEnabled: boolean; rows: TrialPerson[]; person: string | null }) {
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [ids, setIds] = useState<string[]>(person ? [person] : []);
  const [draft, setDraft] = useState<TrialDraft>({ subject: "", body: "", channel: "email" });
  const [result, setResult] = useState<Awaited<ReturnType<typeof simulateTrial>>>();
  const [busy, setBusy] = useState(false);
  const matches = filterTrial(rows, filter, search);
  const [selectedOnly, setSelectedOnly] = useState(false);
  const selected = new Set(ids);
  const displayed = selectedOnly ? matches.filter(row => selected.has(row.id)) : matches;
  const currentPage = Math.max(0, Math.min(page, Math.ceil(displayed.length / 25) - 1));
  const visible = displayed.slice(currentPage * 25, currentPage * 25 + 25);
  const onPage = visible.filter(row => selected.has(row.id)).length;
  const options = new Map<string, string>([["all", "Alla testkontakter och aktuella testhyresgäster"], ["current", "Alla aktuella testhyresgäster"]]);
  for (const row of rows) {
    for (const home of row.homes) {
      options.set("property:" + home.property, "Fastighet · " + home.address + " · " + home.property);
      if (home.building) options.set(trialBuildingKey(home.property, home.building), home.address + " · " + home.label + " · " + home.building);
    }
    for (const id of row.imports) options.set("import:" + id, "Importjobb · " + id);
  }
  function changeFilter() {
    setPage(0);
    setSelectedOnly(false);
    setResult(undefined);
    setIds(trialSelection(ids, [], false, true));
  }
  function select(people: TrialPerson[], include: boolean) {
    const next = trialSelection(ids, people.map(row => row.id), include);
    if (!next.length) { setSelectedOnly(false); setPage(0); }
    setIds(next);
    setResult(undefined);
  }
  async function review(snapshot: string | null, persist = false) {
    setBusy(true);
    try { setResult(await simulateTrial({ person, audienceKey, ids, search, filter, draft, snapshot, persist })); }
    catch { setResult(null); }
    finally { setBusy(false); }
  }
  return <fieldset disabled={busy} aria-busy={busy} className="card min-w-0 space-y-4 p-4 [overflow-wrap:anywhere]">
    <legend className="font-semibold">{person ? "Låst testmottagare" : "Välj testmottagare"}</legend>
    {!person && <>
      <label className="block">Urval<select value={filter} className="input w-full" onChange={event => { setFilter(event.target.value); changeFilter(); }}>
        {[...options].map(([value,label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label className="block">Sök testperson<input className="input w-full" maxLength={120} value={search} onChange={event => { setSearch(event.target.value); changeFilter(); }} /></label>
      <p role="status">{ids.length} markerade av {matches.length} träffar. {onPage} på sidan och {ids.length - onPage} på andra sidor.</p>
      <p>Ändrar du urval eller sökning tas markeringarna bort.</p>
      <div className="flex flex-wrap gap-2">
        <button className="btn-secondary" aria-pressed={selectedOnly} disabled={!ids.length} onClick={() => {setSelectedOnly(!selectedOnly); setPage(0);}}>
          {selectedOnly ? "Visa alla träffar" : "Visa bara markerade"}
        </button>
        {!selectedOnly && <button className="btn-secondary" onClick={() => select(visible, true)}>Markera sidan ({visible.length})</button>}
        <button className="btn-secondary" disabled={!onPage} onClick={() => select(visible, false)}>Avmarkera sidan ({onPage})</button>
        {!selectedOnly && <button className="btn-secondary" onClick={() => select(matches, true)}>Markera alla träffar ({matches.length})</button>}
        <button className="btn-secondary" disabled={!ids.length} onClick={() => select(matches, false)}>Avmarkera alla</button>
      </div>
    </>}
    {visible.map(row => <label key={row.id} className="flex min-h-11 items-center gap-3">
      <input type="checkbox" className="h-5 w-5 shrink-0" disabled={Boolean(person)} checked={selected.has(row.id)} onChange={event => select([row], event.target.checked)} />
      <span>{row.name} · {row.email} · {row.id}{!row.optional && " · Har valt bort frivillig information"}
        {row.optional && row.shared && draft.channel !== "portal" && " · Delad adress, inget mejl"}
        {row.optional && !row.portal && draft.channel !== "email" && " · Saknar aktivt portalkonto"}
      </span>
    </label>)}
    {displayed.length > 25 && <nav aria-label="Mottagarsidor" className="flex flex-wrap items-center gap-2">
      <button className="btn-secondary" disabled={!currentPage} onClick={() => setPage(currentPage-1)}>Föregående</button>
      Sida {currentPage+1} av {Math.ceil(displayed.length/25)}
      <button className="btn-secondary" disabled={(currentPage+1)*25 >= displayed.length} onClick={() => setPage(currentPage+1)}>Nästa</button>
    </nav>}
    <label className="block">Kanal<select value={draft.channel} className="input w-full" onChange={event => { setDraft({ ...draft, channel: event.target.value as TrialDraft["channel"] }); setResult(undefined); }}>
      <option value="email">E-post</option><option value="portal">Mina sidor</option><option value="both">Båda utan extra avisering</option>
    </select></label>
    <label className="block">Rubrik<input className="input w-full" maxLength={200} value={draft.subject} onChange={event => { setDraft({ ...draft, subject: event.target.value }); setResult(undefined); }} /></label>
    <label className="block">Meddelande<textarea className="input w-full" rows={6} maxLength={8000} value={draft.body} onChange={event => { setDraft({ ...draft, body: event.target.value }); setResult(undefined); }} /></label>
    <button className="btn-secondary" disabled={!ids.length || !draft.subject.trim() || !draft.body.trim()} onClick={() => review(null)}>Granska provet</button>
    {result === null && <p role="alert">Provet kunde inte bekräftas. Kontrollera urvalet, ladda om sidan och granska igen.</p>}
    {result && <section role="status" className="space-y-2 rounded-lg bg-stone-50 p-4">
      <h2 className="font-semibold">{result.confirmed ? "Simuleringen är klar. Inget har skickats." : "Förhandsgranskning"}</h2>
      <p className="font-medium">{draft.subject.trim()}</p><p className="whitespace-pre-wrap">{draft.body.trim()}</p>
      <p>{ids.length} personer · {result.email} enskilda mejl · {result.portal} portalmeddelanden</p>
      <p>{result.optedOut} bortval · {result.shared} delade adresser undantagna · {result.missingAccount} utan aktivt portalkonto för vald kanal</p>
      {!result.confirmed && result.email + result.portal > 0 && <button className="btn-primary" onClick={() => review(result.snapshot)}>Bekräfta simulering</button>}
      {result.confirmed && queueEnabled && (result.queueId
        ? <Link className="btn-primary" href={"/admin/meddelanden/prov?" + new URLSearchParams({ jobb: result.queueId, ...(person ? { person } : {}) })}>Öppna provkön</Link>
        : <button className="btn-secondary" onClick={() => review(result.snapshot, true)}>Spara provet i separat testkö</button>)}
    </section>}
  </fieldset>;
}
