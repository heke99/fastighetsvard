"use client";
import { signedMessage } from "@/lib/mail-signature";
import { MailSignature } from "./MailSignature";
import { useState } from "react";
import type { Contact } from "@/lib/services/property-notice";

export function NoticeForm({ label, contacts, send }: { label: string; contacts: Contact[]; send: (data: FormData) => Promise<string> }) {
  const [draft, setDraft] = useState<FormData | null>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState("");
  const [checked, setChecked] = useState<string[]>([]);
  const eligible = contacts.filter(p => p.email?.trim());
  const contracts = eligible.filter(p => p.source === "contract");
  const selected = contacts.filter(p => draft?.getAll("recipient").includes(p.id));
  if (!eligible.length) return <p>Ingen på sidan har en ordinarie e-postadress.</p>;
  return <details>
    <summary className="cursor-pointer font-semibold text-brand-700">Mejla driftinformation · {eligible.length} med e-post på den här sidan</summary>
    <p className="my-3 text-sm">Endast nödvändig driftinformation. Varje person får ett eget mejl. {contacts.length-eligible.length} saknar ordinarie e-post. Andra sidor ingår inte.</p>
    <form hidden={!!draft} className="space-y-3" onSubmit={e => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      if (!data.has("recipient")) { setResult("Välj minst en mottagare."); return; }
      for (const field of ["subject","body"]) {
        const value = String(data.get(field) ?? "").trim();
        if (!value) { setResult("Ange både ämne och meddelande."); return; }
        data.set(field,value);
      }
      setResult(""); setDraft(data);
    }}>
      <fieldset><legend className="font-medium">Välj mottagare</legend>
        <p className="my-2 text-sm">Även kunder märkta ”Enbart fakturaadress” får mejl om du väljer dem. Kontrollera att de berörs.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary" onClick={() => setChecked(eligible.map(p => p.id))}>Markera alla på sidan ({eligible.length})</button>
          {contracts.length > 0 && <button type="button" className="btn-secondary" onClick={() => setChecked(contracts.map(p => p.id))}>Endast aktiva avtal ({contracts.length})</button>}
          <button type="button" className="btn-secondary" onClick={() => setChecked([])}>Avmarkera alla</button>
        </div>
        <p aria-live="polite" className="mt-2 text-sm">{checked.length} av {eligible.length} valda</p>
        {eligible.map(p => <label key={p.id} className="flex min-h-11 items-center gap-2 break-all">
          <input type="checkbox" name="recipient" value={p.id} checked={checked.includes(p.id)}
            onChange={event => setChecked(event.target.checked ? [...checked,p.id] : checked.filter(id => id !== p.id))}/>
          <span>{p.name} · {p.email} · {p.source === "billing" ? "Enbart fakturaadress" : p.source === "assigned" ? "Vald fastighet · kontakt" : "Aktivt avtal"}</span>
        </label>)}
      </fieldset>
      <label className="block">Ämne<input required maxLength={200} className="input" name="subject"/></label>
      <label className="block">Meddelande<textarea required maxLength={8000} className="input" rows={6} name="body"/></label>
      <MailSignature/>
      <button className="btn-primary">Granska utskick</button>
    </form>
    {draft && <div className="space-y-3 break-words">
      <p>Från FaddeBo &lt;info@faddebo.se&gt;</p>
      <p>{label} · {selected.length} mottagare, varav {selected.filter(p => p.source === "billing").length} med enbart fakturaadress</p>
      <h3 className="font-semibold">{String(draft.get("subject"))}</h3>
      <p className="whitespace-pre-wrap">{signedMessage(draft)}</p>
      <ul>{selected.map(p => <li key={p.id}>{p.name} · {p.email}{p.source === "billing" && " · Enbart fakturaadress"}{p.source === "assigned" && " · Vald fastighet"}</li>)}</ul>
      {!result && <form className="space-y-3" onSubmit={async e => {
        e.preventDefault(); if (pending) return;
        setPending(true); draft.set("operational","yes");
        try { setResult(await send(draft)); }
        catch { setResult("Okänt resultat. Kontrollera Resend innan du försöker igen."); }
        finally { setPending(false); }
      }}>
        <label className="block"><input type="checkbox" required/> Jag har kontrollerat att alla valda för {label} berörs av den nödvändiga driftinformationen, även de utan avtal.</label>
        <button type="button" disabled={pending} className="btn-secondary" onClick={() => setDraft(null)}>Ändra</button>
        <button disabled={pending} className="btn-primary">{pending ? "Skickar …" : "Skicka till " + selected.length + " mottagare"}</button>
      </form>}
    </div>}
    <p role="status">{result}</p>
  </details>;
}
