"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";
import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";
import { describeSavedSearch, normalizeSavedSearch } from "@/lib/saved-search";

const categories = { "/lediga-bostader": "Hyresbostäder", "/lokaler": "Lokaler", "/lediga-objekt": "Bostäder och lokaler", "/till-salu": "Till salu", "/parkering": "Parkering" };
const flags = { elevator: "Hiss", accessible: "Tillgänglighetsanpassat", parking: "Parkering", storage: "Förråd", shortTerm: "Korttidsavtal", balcony: "Balkong", patio: "Uteplats", furnished: "Möblerat", pets: "Husdjur tillåtna", student: "Studentbostad", senior: "Seniorboende" };

export function SavedSearchEditor({ search, page }: { search: { id: string; name: string; criteria: Record<string, string>; updatedAt: string }; page: number }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [name, setName] = useState(search.name);
  const [criteria, setCriteria] = useState(() => normalizeSavedSearch(search.criteria));
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const normalized = normalizeSavedSearch(criteria);
  const dirty = !saved && (name !== search.name || JSON.stringify(normalized) !== JSON.stringify(normalizeSavedSearch(search.criteria)));
  const parking = criteria.basePath === "/parkering";
  const sale = criteria.basePath === "/till-salu";
  const housing = !parking && !["/lokaler", "/lediga-objekt"].includes(criteria.basePath);
  const set = (key: string, value: string) => { setSaved(false); setCriteria(previous => ({ ...previous, [key]: value })); };
  async function save(navigate = true) {
    if (pending || !form.current?.reportValidity()) return false;
    setPending(true); setError("");
    try {
      const response = await fetch("/api/auth/saved-searches", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        id: search.id, expectedUpdatedAt: search.updatedAt, name, criteria: normalized,
      }) });
      const result = await response.json().catch(() => null);
      if (!response.ok) { setError(result?.error?.message ?? "Sökningen kunde inte sparas. Dina ändringar finns kvar."); return false; }
      setSaved(true);
      if (navigate) { router.replace(`/mina-sidor/bevakningar?sida=${page}&sparad=1`); router.refresh(); }
      return true;
    } catch { setError("Svaret uteblev. Dina ändringar finns kvar. Försök igen med samma uppgifter."); return false; }
    finally { setPending(false); }
  }
  function input(key: string, label: string, type = "text") {
    return <div key={key}><label htmlFor={`saved-${key}`} className="label">{label}</label><input id={`saved-${key}`} type={type} value={criteria[key] ?? ""} onChange={event => set(key, event.target.value)} maxLength={type === "text" ? 200 : undefined} step={type === "number" ? "any" : undefined} min={type === "number" && key !== "floorMin" ? 0 : undefined} className="input" /></div>;
  }
  return <>
    <UnsavedChangesGuard dirty={dirty} busy={pending} save={() => save(false)} />
    <form ref={form} onSubmit={event => { event.preventDefault(); void save(); }} className="card space-y-5 p-5" aria-busy={pending}>
      {error && <p role="alert" className="form-error">{error}</p>}
      <SessionRecoveryNotice message={error} />
      <fieldset disabled={pending} className="space-y-5">
        <legend className="sr-only">Ändra sparad sökning</legend>
        <div><label htmlFor="saved-name" className="label">Namn på sökningen</label><input id="saved-name" value={name} onChange={event => { setSaved(false); setName(event.target.value); }} maxLength={120} required className="input" /></div>
        <div><label htmlFor="saved-category" className="label">Typ av objekt</label><select id="saved-category" value={criteria.basePath} onChange={event => set("basePath", event.target.value)} className="input">{Object.entries(categories).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></div>
        <div className="grid gap-4 sm:grid-cols-2">
          {input("q", "Fritext")}{input("city", "Ort")}{input("area", "Område")}
          {input(sale ? "priceMin" : "rentMin", sale ? "Pris från (kr)" : "Hyra från (kr/mån)", "number")}
          {input(sale ? "priceMax" : "rentMax", sale ? "Pris till (kr)" : "Hyra till (kr/mån)", "number")}
          {!parking && input("areaMin", "Minsta yta (m²)", "number")}
          {housing && input("rooms", "Minst antal rum", "number")}{housing && input("floorMin", "Lägsta våning", "number")}
          {input("moveIn", "Tillträde senast", "date")}
          <div><label htmlFor="saved-sort" className="label">Sortering</label><select id="saved-sort" value={normalized.sort ?? ""} onChange={event => set("sort", event.target.value)} className="input"><option value="">Senast publicerade</option><option value={sale ? "price_asc" : "rent_asc"}>{sale ? "Lägsta pris" : "Lägsta hyra"} först</option><option value={sale ? "price_desc" : "rent_desc"}>{sale ? "Högsta pris" : "Högsta hyra"} först</option>{!parking && <option value="area_desc">Största yta först</option>}<option value="move_in">Tidigaste tillträde först</option></select></div>
        </div>
        <fieldset><legend className="label">Önskemål</legend><div className="grid gap-2 sm:grid-cols-2">{Object.entries(flags).filter(([key]) => parking ? ["accessible", "shortTerm"].includes(key) : housing || ["elevator", "accessible", "parking", "storage", "shortTerm"].includes(key)).map(([key, label]) => <label key={key} className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={criteria[key] === "1"} onChange={event => set(key, event.target.checked ? "1" : "")} className="h-5 w-5" />{label}</label>)}</div></fieldset>
        <p className="rounded-lg bg-stone-50 p-3 text-sm text-stone-700">{describeSavedSearch(normalized)}</p>
        <p className="text-sm text-stone-600">Det här sparar dina filter. Automatisk e-postbevakning är inte aktiverad.</p>
        <button type="submit" className="btn-primary" disabled={pending}>{pending ? "Sparar …" : "Spara sökning"}</button>
      </fieldset>
    </form>
  </>;
}
