"use client";
import { MailSignature } from "../MailSignature";
import { useState } from "react";

export function CustomerMailForm({email,name,send}:{
  email:string; name:string; send:(form:FormData)=>Promise<string>;
}) {
  const [pending,setPending] = useState(false);
  const [result,setResult] = useState("");
  return <details className="rounded-lg border p-4">
    <summary className="cursor-pointer font-semibold text-brand-700">Skicka via FaddeBo</summary>
    <p className="mt-3 break-words">Till {name} &lt;{email}&gt;</p>
    <p className="text-sm">Från FaddeBo &lt;info@faddebo.se&gt;</p>
    <form className="mt-3 space-y-3" onSubmit={async event=>{
      event.preventDefault();
      if (pending || result) return;
      const form = new FormData(event.currentTarget);
      setPending(true);
      try { setResult(await send(form)); }
      catch { setResult("Okänt resultat. Kontrollera Resend innan du försöker igen."); }
      finally { setPending(false); }
    }}>
      <fieldset className="space-y-3" disabled={pending || !!result}>
        <label className="block">Ämne<input name="subject" required pattern={".*\\S.*"} maxLength={200} className="input"/></label>
        <label className="block">Meddelande<textarea name="body" rows={6} required maxLength={8000} className="input"
          onChange={e=>e.target.setCustomValidity(e.target.value.trim() ? "" : "Ange ett meddelande.")}/></label>
        <MailSignature/>
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="confirm" value="yes" required/> Jag har kontrollerat mottagaren och att mejlet gäller kundens ärende.</label>
        <button className="btn-primary">{pending ? "Skickar …" : "Skicka mejl via FaddeBo"}</button>
      </fieldset>
      <p role="status">{result}</p>
      {result && <button type="button" className="btn-secondary" onClick={e=>{
        e.currentTarget.form?.reset(); setResult("");
      }}>Skriv nytt mejl</button>}
    </form>
  </details>;
}
