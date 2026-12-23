"use client";
import { useState } from "react";

export function PropertyChoice({save,choice,properties}:{
  save:(form:FormData)=>Promise<boolean>;choice:string;
  properties:{id:string;address:string;city:string;name:string}[];
}) {
  const [pending,setPending] = useState(false);
  const [error,setError] = useState(false);
  return <form className="space-y-2" onSubmit={async event=>{
    event.preventDefault();
    if (pending) return;
    setPending(true);
    try { setError(!await save(new FormData(event.currentTarget))); }
    catch { setError(true); }
    finally { setPending(false); }
  }}>
    <label className="label">Koppla kund till fastighet
      <select className="input" name="property" defaultValue={choice} required>
        <option value="auto">Automatiskt från adress</option>
        <option value="none">Utan koppling</option>
        {!["auto","none"].includes(choice) && !properties.some(p=>p.id===choice) && <option value={choice} disabled>Fastigheten saknas</option>}
        {properties.map(p=><option key={p.id} value={p.id}>{p.address}, {p.city} · {p.name}</option>)}
      </select>
    </label>
    <button className="btn-secondary" disabled={pending}>{pending ? "Sparar …" : "Spara koppling"}</button>
    {error && <p role="alert">Ändringen kunde inte bekräftas. Ladda om personkortet innan du försöker igen.</p>}
  </form>;
}
