"use client";
import { useEffect, useState } from "react";

type Unit = { id: string; label: string; rent: string; price: string };
export function NewListingChoices({ units, initialUnitId }: { units: Unit[]; initialUnitId?: string }) {
  const [query, setQuery] = useState("");
  const [unitId, setUnitId] = useState(units.some(unit => unit.id === initialUnitId) ? initialUnitId! : "");
  const [selected, setSelected] = useState(units.find(unit => unit.id === initialUnitId));
  const [results, setResults] = useState(units);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(units.length);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [category, setCategory] = useState("RENTAL");
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true); setError("");
      try {
        const response = await fetch(`/admin/annonser/objektsok?${new URLSearchParams({ q: query, sida: String(page) })}`, { signal: controller.signal, cache: "no-store" });
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.items)) throw new Error(data.error ?? "Objekten kunde inte hämtas.");
        setResults(data.items); setTotal(data.total);
      } catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Sökningen kunde inte slutföras."); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query, page, retry]);
  const matches = selected && !results.some(unit => unit.id === selected.id) ? [selected, ...results] : results;
  return (
    <>
      <div className="sm:col-span-2">
        <label htmlFor="unit-search" className="label">Hitta objekt</label>
        <input id="unit-search" type="search" maxLength={120} className="input" value={query} onChange={event => { setQuery(event.target.value); setPage(1); }} placeholder="Sök adress eller objektsnummer i hela beståndet" aria-describedby="unit-search-status" />
        <label htmlFor="unitId" className="label mt-3">Välj objekt</label>
        <select id="unitId" name="unitId" required className="input" value={unitId} onChange={event => { setUnitId(event.target.value); setSelected(matches.find(unit => unit.id === event.target.value)); }}>
          <option value="">Välj objekt …</option>
          {matches.map(unit => <option key={unit.id} value={unit.id}>{unit.label}</option>)}
        </select>
        <p id="unit-search-status" role="status" className="mt-2 text-sm text-stone-600">{loading ? "Söker objekt …" : `${total} objekt i urvalet. Valt objekt behålls när du söker.`}</p>
        {error && <p role="alert" className="text-sm text-red-800">{error} <button type="button" className="btn-secondary" onClick={() => setRetry(value => value + 1)}>Försök igen</button></p>}
        {total === 0 && !loading && !error && <p className="mt-1 text-sm">Inga matchande objekt. Prova ett annat objektsnummer eller en annan adress.</p>}
        {(page > 1 || total > 50) && <div className="mt-2 flex items-center gap-2"><button type="button" disabled={loading || page <= 1} className="btn-secondary" onClick={() => setPage(value => value - 1)}>Föregående objekt</button><span className="text-sm">{page} / {Math.max(1, Math.ceil(total / 50))}</span><button type="button" disabled={loading || page * 50 >= total} className="btn-secondary" onClick={() => setPage(value => value + 1)}>Nästa objekt</button></div>}
      </div>
      <div>
        <label htmlFor="category" className="label">Kategori</label>
        <select id="category" name="category" required value={category} onChange={event => setCategory(event.target.value)} className="input">
          <option value="RENTAL">Uthyrning</option>
          <option value="SALE">Försäljning</option>
          <option value="COMMERCIAL">Lokal</option>
          <option value="PARKING">Parkering</option>
        </select>
      </div>
      <div>
        {category === "SALE" ? (
          <><label htmlFor="price" className="label">Pris (kr)</label><input key="price" id="price" name="price" type="number" min="0.01" step="0.01" className="input" placeholder={selected?.price || "Objektets pris"} /></>
        ) : (
          <><label htmlFor="rent" className="label">Hyra (kr/mån)</label><input key="rent" id="rent" name="rent" type="number" min="0.01" step="0.01" className="input" placeholder={selected?.rent || "Objektets hyra"} /></>
        )}
        <p className="mt-1 text-xs text-stone-600">Lämna tomt om du vill använda objektets befintliga belopp.</p>
      </div>
    </>
  );
}
