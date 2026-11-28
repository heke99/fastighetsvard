"use client";
import { useState } from "react";

type Unit = { id: string; label: string; rent: string; price: string };
export function NewListingChoices({ units, initialUnitId }: { units: Unit[]; initialUnitId?: string }) {
  const [query, setQuery] = useState("");
  const [unitId, setUnitId] = useState(units.some(unit => unit.id === initialUnitId) ? initialUnitId! : "");
  const [category, setCategory] = useState("RENTAL");
  const selected = units.find(unit => unit.id === unitId);
  const matches = units.filter(unit => unit.id === unitId || unit.label.toLocaleLowerCase("sv-SE").includes(query.trim().toLocaleLowerCase("sv-SE")));
  return (
    <>
      <div className="sm:col-span-2">
        <label htmlFor="unit-search" className="label">Hitta objekt</label>
        <input id="unit-search" type="search" className="input" value={query} onChange={event => setQuery(event.target.value)} placeholder="Sök adress eller objektsnummer" />
        <label htmlFor="unitId" className="label mt-3">Välj objekt</label>
        <select id="unitId" name="unitId" required className="input" value={unitId} onChange={event => setUnitId(event.target.value)}>
          <option value="">Välj objekt …</option>
          {matches.map(unit => <option key={unit.id} value={unit.id}>{unit.label}</option>)}
        </select>
        {matches.length === 0 && <p role="status" className="mt-1 text-sm">Inga matchande objekt.</p>}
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
