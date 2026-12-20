"use client";
import { useEffect, useState } from "react";
import type { ContractUnitChoice } from "@/lib/repositories/contract-unit-choices";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";
export function ExistingTenantUnitFields({ initial }: { initial: { items: ContractUnitChoice[]; total: number } }) {
  const [query,setQuery] = useState(""); const [page,setPage] = useState(1); const [result,setResult] = useState(initial);
  const [selected,setSelected] = useState<ContractUnitChoice | null>(null); const [loading,setLoading] = useState(false); const [error,setError] = useState(""); const [retry,setRetry] = useState(0);
  const [rent,setRent] = useState(""); const [deposit,setDeposit] = useState(""); const [notice,setNotice] = useState("3");
  useEffect(() => {
    const abort = new AbortController(); const timer = window.setTimeout(async () => {
      setLoading(true); setError("");
      try { const response = await fetch(`/admin/hyresgaster/objektsok?${new URLSearchParams({q:query,sida:String(page)})}`, { signal: abort.signal, cache: "no-store" }); const data = await response.json(); if (!response.ok) throw new Error(data.error ?? "Objekten kunde inte hämtas."); setResult(data); }
      catch (error) { if (!abort.signal.aborted) setError(error instanceof Error ? error.message : "Sökningen misslyckades."); }
      finally { if (!abort.signal.aborted) setLoading(false); }
    },250); return () => { window.clearTimeout(timer); abort.abort(); };
  },[query,page,retry]);
  const choices = selected && !result.items.some(unit => unit.id === selected.id) ? [selected,...result.items] : result.items;
  return <><div className="sm:col-span-2 space-y-2"><label htmlFor="tenant-unit-search" className="label">Sök objekt utan pågående eller kommande bindande avtal</label><input id="tenant-unit-search" type="search" onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} className="input" maxLength={120} value={query} onChange={event => { setQuery(event.target.value);setPage(1); }} placeholder="Sök adress, ort eller objektsnummer"/><label htmlFor="unitId" className="label">Objekt</label><select id="unitId" name="unitId" required className="input" value={selected?.id ?? ""} onChange={event => { const choice = choices.find(unit=>unit.id===event.target.value) ?? null; setSelected(choice); setRent(choice?.rent ?? ""); setDeposit(choice?.deposit ?? ""); setNotice(String(choice?.noticePeriodMonths ?? 3)); }}><option value="">Välj objekt …</option>{choices.map(unit => <option key={unit.id} value={unit.id}>{unit.label}</option>)}</select><p role="status" className="text-sm text-stone-600">{loading ? "Söker objekt …" : `${result.total} objekt matchar. Valt objekt behålls när du söker.`}</p>{error && <><p role="alert" className="text-sm text-red-800">{error}</p><SessionRecoveryNotice message={error}/><button type="button" onClick={()=>setRetry(value=>value+1)} className="btn-secondary">Försök igen</button></>}{(page>1 || result.total>50) && <div className="flex flex-wrap items-center gap-2"><button type="button" disabled={loading || page===1} className="btn-secondary" onClick={()=>setPage(value=>value-1)}>Föregående objekt</button><span>{page} / {Math.max(1,Math.ceil(result.total/50))}</span><button type="button" disabled={loading || page*50>=result.total} className="btn-secondary" onClick={()=>setPage(value=>value+1)}>Nästa objekt</button></div>}</div>
    <div><label htmlFor="rent" className="label">Hyra (kr/mån)</label><input id="rent" name="rent" type="number" min="0.01" step="0.01" required value={rent} onChange={event=>setRent(event.target.value)} className="input"/></div>
    <div><label htmlFor="deposit" className="label">Deposition (kr)</label><input id="deposit" name="deposit" type="number" min="0" step="0.01" value={deposit} onChange={event=>setDeposit(event.target.value)} className="input"/></div>
    <div><label htmlFor="noticePeriodMonths" className="label">Uppsägningstid (månader)</label><input id="noticePeriodMonths" name="noticePeriodMonths" type="text" inputMode="numeric" pattern="[0-9]|[12][0-9]|3[0-6]" title="Ange ett heltal mellan 0 och 36" value={notice} onChange={event=>setNotice(event.target.value)} className="input"/></div></>;
}
