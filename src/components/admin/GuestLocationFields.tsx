"use client";

import { useRef, useState } from "react";
import { loadGuestPropertyUnits, searchGuestProperties } from "@/app/admin/felanmalan/guest-location-actions";

type LocationOption = { id: string; label: string };

export function GuestLocationFields({ requestId, guestAddress, guestCity, initialProperty, initialUnit, commonArea, requestedKey, verifiedKey }: {
  requestId: string; guestAddress: string; guestCity: string; initialProperty: LocationOption | null;
  initialUnit: LocationOption | null; commonArea: boolean; requestedKey: boolean; verifiedKey: boolean;
}) {
  const [address, setAddress] = useState(guestAddress ?? "");
  const [city, setCity] = useState(guestCity ?? "");
  const [results, setResults] = useState<Awaited<ReturnType<typeof searchGuestProperties>> | null>(null);
  const [query, setQuery] = useState({ address, city });
  const [property, setProperty] = useState(initialProperty);
  const [unit, setUnit] = useState(initialUnit?.id ?? "");
  const [units, setUnits] = useState(initialUnit ? [initialUnit] : []);
  const [confirmed, setConfirmed] = useState(false);
  const [verify, setVerify] = useState(verifiedKey);
  const [searching, setSearching] = useState(false);
  const [loadingUnits, setLoadingUnits] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [unitsError, setUnitsError] = useState(false);
  const unitRequest = useRef(0);

  async function search(page: number, terms = { address, city }) {
    setSearching(true);
    setSearchError(false);
    try {
      setResults(await searchGuestProperties(requestId, terms.address, terms.city, page));
      setQuery(terms);
    } catch {
      setSearchError(true);
    } finally {
      setSearching(false);
    }
  }

  async function selectProperty(choice: LocationOption, retainUnit = false) {
    setProperty(choice);
    if (!retainUnit) {
      setUnit("");
      setUnits([]);
      setVerify(false);
      setConfirmed(false);
    }
    if (commonArea) return;
    const call = ++unitRequest.current;
    setLoadingUnits(true);
    setUnitsError(false);
    try {
      const choices = await loadGuestPropertyUnits(requestId, choice.id);
      if (call === unitRequest.current) setUnits(choices);
    } catch {
      if (call === unitRequest.current) setUnitsError(true);
    } finally {
      if (call === unitRequest.current) setLoadingUnits(false);
    }
  }

  return <div className="space-y-3">
    <div className="grid gap-3 sm:grid-cols-2" onKeyDown={event => {
      if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
      event.preventDefault();
      if (!searching) void search(1);
    }}>
      <label className="label">Gatuadress<input type="search" className="input" maxLength={200} value={address} onChange={e => { setAddress(e.target.value); setConfirmed(false); setVerify(false); }} /></label>
      <label className="label">Ort<input type="search" className="input" maxLength={100} value={city} onChange={e => { setCity(e.target.value); setConfirmed(false); setVerify(false); }} /></label>
    </div>
    <button type="button" className="btn-secondary" onClick={() => void search(1)} disabled={searching}>{searching ? "Söker …" : "Sök fastighet"}</button>
    {searchError && <p role="alert">Fastigheterna kunde inte läsas. Försök igen.</p>}
    {results && <div aria-busy={searching}>
      {results.properties.length ? <ul className="space-y-1">{results.properties.map(choice => <li key={choice.id}>
        <button type="button" className="btn-secondary text-left" aria-pressed={property?.id === choice.id} onClick={() => void selectProperty(choice)}>{choice.label}</button>
      </li>)}</ul> : <p role="status">Inga fastigheter matchar adressen och orten.</p>}
      {(results.page > 1 || results.hasNext) && <nav aria-label="Sidor med fastigheter" className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" className="btn-secondary" disabled={searching || results.page === 1} onClick={() => void search(results.page - 1, query)}>Föregående</button>
        <span>Sida {results.page}</span>
        <button type="button" className="btn-secondary" disabled={searching || !results.hasNext} onClick={() => void search(results.page + 1, query)}>Nästa</button>
      </nav>}
    </div>}
    <input type="hidden" name="propertyId" value={property?.id ?? ""} />
    {property && <p role="status">Vald fastighet: {property.label}</p>}
    {property && !commonArea && <div aria-busy={loadingUnits}>
      <label className="label" htmlFor="guest-unit">Rätt lägenhet eller lokal</label>
      <select className="input" id="guest-unit" name="unitId" required disabled={loadingUnits || unitsError} value={unit}
        onChange={e => { setUnit(e.target.value); setVerify(false); setConfirmed(false); }}>
        <option value="">{loadingUnits ? "Läser objekt …" : "Välj objekt"}</option>
        {units.map(choice => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
      </select>
      {(unitsError || (initialUnit && initialProperty?.id === property.id && units.length === 1)) &&
        <button type="button" className="btn-secondary mt-2" disabled={loadingUnits} onClick={() => void selectProperty(property, true)}>Hämta objekt för vald fastighet</button>}
      {unitsError && <p role="alert">Objekten kunde inte läsas. Försök igen.</p>}
    </div>}
    {!commonArea && requestedKey && <label className="flex min-h-11 items-start gap-3"><input className="mt-1 h-5 w-5" type="checkbox" name="verifiedKey" value="yes" checked={verify} disabled={!unit || loadingUnits || unitsError} onChange={e => setVerify(e.target.checked)} /><span>Jag har kontaktat anmälaren, verifierat att personen har rätt att lämna tillstånd för det valda objektet och bekräftat huvudnyckeltillståndet för just detta ärende.</span></label>}
    <label className="flex min-h-11 items-start gap-3"><input className="mt-1 h-5 w-5" type="checkbox" name="locationConfirmed" value="yes" required checked={confirmed} disabled={!property || (!commonArea && (!unit || loadingUnits || unitsError))} onChange={e => setConfirmed(e.target.checked)} /><span>Jag har jämfört adress och ort med anmälan och bekräftar att vald plats är rätt.</span></label>
  </div>;
}
