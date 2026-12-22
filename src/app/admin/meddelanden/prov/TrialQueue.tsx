"use client";

import Link from "next/link";
import { useState } from "react";
import type { TrialControl, TrialSummary } from "@/lib/mail-trial";
import { controlTrial, readTrialReceipts } from "./actions";

export function TrialQueue({ initial, person }: { initial: TrialSummary; person: string | null }) {
  const [summary, setSummary] = useState(initial);
  const [mode, setMode] = useState<TrialControl>("delivered");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [history, setHistory] = useState<Awaited<ReturnType<typeof readTrialReceipts>>>();
  async function loadPage(page: number) {
    setBusy(true);
    try { setHistory(await readTrialReceipts(person, initial.id, page)); }
    catch { setHistory(null); }
    finally { setBusy(false); }
  }
  async function run(command: TrialControl) {
    setBusy(true);
    try {
      const current = await controlTrial({ person, batch: initial.id, command });
      if (current) setSummary(current);
      setHistory(undefined);
      setFailed(!current);
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }
  return <section className="max-w-3xl space-y-4">
    <Link href={"/admin/meddelanden/prov" + (person ? "?person=" + encodeURIComponent(person) : "")} className="btn-secondary">Till provutskick</Link>
    <h1 className="text-2xl font-bold">Provkö för simulerade leveranser</h1>
    <p className="[overflow-wrap:anywhere]">Provutskick {summary.id}</p>
    <p>Inga mejl skickas. Varje omgång simulerar högst 20 försändelser per sekund i bolaget. Spara sidans länk för att fortsätta senare.</p>
    <div role="status" className="card space-y-2 p-4">
      <p>{summary.paused ? "Pausad" : "Aktiv"} · {summary.pending + summary.processing ? "Kötid" : "Total tid"} {summary.ageSeconds} sekunder</p>
      <p>{summary.pending} väntar · {summary.processing} behandlas · {summary.delivered} simulerade leveranser</p>
      <p>{summary.skipped} ändrade mottagare · {summary.bounced} studsar · {summary.permanent} slutliga fel · {summary.unknown} okända utfall</p>
    </div>
    <fieldset disabled={busy} className="space-y-3">
      <label className="block">Simulerat utfall<select className="input w-full" value={mode} onChange={event => setMode(event.target.value as TrialControl)}>
        <option value="delivered">Levererat</option><option value="temporary">Tillfälligt fel med nytt försök</option>
        <option value="permanent">Permanent fel</option><option value="bounced">Studs</option>
        <option value="unknown">Okänt utfall utan nytt försök</option>
      </select></label>
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={summary.paused || !summary.pending} onClick={() => run(mode)}>Simulera nästa omgång</button>
        <button className="btn-secondary" onClick={() => run(summary.paused ? "resume" : "pause")}>{summary.paused ? "Återuppta" : "Pausa"}</button>
        <button className="btn-secondary" onClick={() => run("status")}>Uppdatera status</button>
      </div>
    </fieldset>
    <button className="btn-secondary" disabled={busy} onClick={() => loadPage(1)}>Visa simulerade kvittenser</button>
    {history && <section className="space-y-3 [overflow-wrap:anywhere]">
      <h2 className="font-semibold">Simulerad leveranshistorik</h2>
      {history.rows.map(row => <details className="card p-3" key={row.id}>
        <summary className="cursor-pointer">Testperson {row.personId} · {row.channel === "email" ? "E-post" : "Mina sidor"} · {labels[row.status] ?? row.status} · {row.attempts} försök</summary>
        <p>Försändelse {row.id}</p>
        <ol>{row.history.map((item, index) => <li key={index}>
          {new Date(item.time).toLocaleString("sv-SE", { timeZone: "Europe/Stockholm" })} · {labels[item.event] ?? "Okänd händelse"} {item.providerId}
        </li>)}</ol>
      </details>)}
      <nav className="flex flex-wrap items-center gap-3" aria-label="Kvittenser">
        <button disabled={busy || history.page === 1} className="btn-secondary" onClick={() => loadPage(history.page-1)}>Föregående</button>
        Sida {history.page} av {Math.ceil(history.total/20)}
        <button disabled={busy || history.page * 20 >= history.total} className="btn-secondary" onClick={() => loadPage(history.page+1)}>Nästa</button>
      </nav>
    </section>}
    {history === null && <p role="alert">Kvittenserna kunde inte läsas.</p>}
    {failed && <p role="alert">Kön kunde inte bekräftas. Kontrollera status före nästa omgång.</p>}
  </section>;
}

const labels: Record<string, string> = {
  pending: "Väntar", processing: "Behandlas", skipped: "Undantagen",
  not_eligible: "Ingår inte längre i urvalet", opted_out: "Har valt bort frivillig information",
  address_shared: "Delad e-postadress", account_missing: "Saknar aktivt portalkonto",
  claimed: "Försök påbörjat", scope_changed: "Ändrat urval", delivered: "Levererat", temporary: "Tillfälligt fel",
  permanent: "Slutligt fel", bounced: "Studs", unknown: "Okänt utfall", lease_expired: "Försöket avbröts med okänt utfall",
};
