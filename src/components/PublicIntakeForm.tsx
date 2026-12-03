"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";
import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";
import Link from "next/link";
import type { IntakeKind, PublicIntakeState } from "@/lib/public-intake";
import { recoverGuestIntake, submitGuestMaintenance, submitGuestInterest } from "@/app/(public)/intake-actions";

type Recovery = { id: string; proof?: string };

export function PublicIntakeForm({ kind, operationId, recoveryProof, recoveryContext = "", listingSlug = "", listingTitle = "" }: {
  kind: IntakeKind; operationId: string; recoveryProof?: string; recoveryContext?: string; listingSlug?: string; listingTitle?: string;
}) {
  const recoveryKey = kind === "maintenance" ? "faddebo:guest-maintenance" : `faddebo:guest-interest:${recoveryContext}`;
  const startNewLabel = kind === "maintenance" ? "Gör en ny felanmälan" : "Gör en ny intresseanmälan";
  const [dirty, setDirty] = useState(false);
  const feedback = useRef<HTMLParagraphElement>(null);
  const [state, action, pending] = useActionState(kind==="maintenance"?submitGuestMaintenance:submitGuestInterest, {status:"idle"} as PublicIntakeState);
  const [recovery, setRecovery] = useState<Recovery | null>(null);
  const [recovered, setRecovered] = useState<PublicIntakeState | null>(null);
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    let previous: Recovery;
    try {
      const entry = sessionStorage.getItem(recoveryKey);
      if (!entry) return;
      previous = JSON.parse(entry);
      if (typeof previous?.id !== "string" || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(previous.id)) return;
    } catch { return; }
    setRecovery(previous);
    if (typeof previous.proof !== "string") {
      setRecovered({status:"idle"});
      return;
    }
    let active = true;
    setChecking(true);
    void recoverGuestIntake(kind, previous.id, previous.proof).then(result => {
      if (!active) return;
      if (result === null) {
        try { sessionStorage.removeItem(recoveryKey); } catch { /* Storage is optional. */ }
        setRecovery(null);
      } else {
        setRecovered(result);
      }
    }).catch(() => {
      if (active) setRecovered({status:"error",message:"Kvittensen kunde inte hämtas just nu. Ladda om sidan för att kontrollera igen."});
    }).finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, [kind, recoveryKey]);
  function startNewIntake() {
    try { sessionStorage.removeItem(recoveryKey); } catch { /* Storage is optional. */ }
    window.location.reload();
  }
  useEffect(() => { if (state.status === "error") feedback.current?.focus(); }, [state]);
  const [commonArea, setCommonArea] = useState("no");
  const [values, setValues] = useState<Record<string,string>>({});
  const set = (name:string,value:string) => setValues(previous=>({...previous,[name]:value}));
  const error = (name:string) => state.fields?.[name] ? <p id={"err-"+name} className="text-sm text-red-700">{state.fields[name]}</p> : null;
  const input = (name:string,label:string,opts:React.InputHTMLAttributes<HTMLInputElement>={}) => <div><label className="label" htmlFor={name}>{label}</label><input id={name} name={name} className="input" {...opts} value={values[name]??""} onChange={e=>set(name,e.target.value)} aria-invalid={!!state.fields?.[name]} aria-describedby={state.fields?.[name]?"err-"+name:undefined}/>{error(name)}</div>;
  const textarea = (name:string,label:string,required:boolean,maxLength:number) => <div><label className="label" htmlFor={name}>{label}</label><textarea id={name} name={name} className="input min-h-32" rows={5} required={required} maxLength={maxLength} value={values[name]??""} onChange={e=>set(name,e.target.value)} aria-invalid={!!state.fields?.[name]} aria-describedby={state.fields?.[name]?"err-"+name:undefined}/>{error(name)}</div>;
  const select = (name:string,label:string,options:string[]) => <div><label className="label" htmlFor={name}>{label}</label><select id={name} name={name} className="input" required={name==="city"} aria-invalid={!!state.fields?.[name]} aria-describedby={state.fields?.[name]?"err-"+name:undefined} value={values[name]??""} onChange={e=>set(name,e.target.value)}>{options.map(option=><option key={option} value={option}>{option||"Välj / inget önskemål"}</option>)}</select>{error(name)}</div>;
  const receipt = state.status === "saved" ? state : recovered;
  if(receipt?.status==="saved") return <section role="status" className="card mt-6 space-y-3 p-6"><h2 className="text-xl font-bold text-brand-800">{receipt.message}</h2><p className="break-all">Referens: {receipt.reference}</p><p>Vi kontaktar dig via uppgifterna du har lämnat. En bekräftelse på din anmälan skickas separat med e-post och kan därför dröja.</p><Link className="btn-primary" href="/">Till startsidan</Link><button type="button" className="btn-secondary" onClick={startNewIntake}>{startNewLabel}</button></section>;
  return <form ref={preserveControlledForm} action={action} aria-busy={pending || checking} onSubmitCapture={() => {
    try { sessionStorage.setItem(recoveryKey, JSON.stringify(recovery ?? { id: operationId, proof: recoveryProof })); } catch { /* Storage is optional. */ }
  }} onChange={() => setDirty(true)} className="card mt-6 space-y-5 p-5 sm:p-7">
    <UnsavedChangesGuard dirty={dirty} busy={pending} />
    <input type="hidden" name="operationId" value={recovery?.id ?? operationId}/><div className="hidden" aria-hidden="true"><label htmlFor="website">Webbplats (lämnas tom)</label><input id="website" name="website" tabIndex={-1} autoComplete="off" defaultValue=""/></div>
    {state.status==="error"&&<p ref={feedback} tabIndex={-1} role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{state.message}</p>}
    {checking && <p role="status">Kontrollerar tidigare inskick …</p>}
    {recovered?.status === "error" && <p role="alert">{recovered.message}</p>}
    {recovery && recovered?.status === "idle" && <p role="status">Vi hittade ingen kvittens. Fyll i samma uppgifter om du vill försöka igen.</p>}
    <fieldset disabled={pending || checking || recovered?.status === "error"} className="contents">
    <p className="text-sm text-stone-600">{kind==="interest" && "Du behöver inget konto. "}Fyll i alla fält som är markerade med *.</p>
    {input("name","Namn *",{required:true,maxLength:150,autoComplete:"name"})}
    <div className="grid gap-4 sm:grid-cols-2">{input("email","E-post *",{required:true,type:"email",maxLength:254,autoComplete:"email"})}{input("phone","Telefonnummer *",{required:true,type:"tel",maxLength:40,autoComplete:"tel"})}</div>
    {kind==="maintenance" ? <>
      {input("address","Gatuadress *",{required:true,maxLength:200,autoComplete:"street-address"})}
      {input("city","Ort *",{required:true,maxLength:100,autoComplete:"address-level2"})}
      <fieldset><legend className="label">Var finns felet?</legend><div className="flex flex-wrap gap-4">{[["no","Lägenhet eller lokal"],["yes","Gemensamt utrymme"]].map(([value,label])=><label className="flex min-h-11 items-center gap-2" key={value}><input type="radio" name="commonArea" value={value} checked={commonArea===value} onChange={()=>setCommonArea(value)}/>{label}</label>)}</div></fieldset>
      {commonArea==="no"?input("apartmentNumber","Lägenhets- eller objektnummer *",{required:true,maxLength:40}):<input type="hidden" name="apartmentNumber" value=""/>}
      <fieldset><legend className="label">Får vi använda huvudnyckel för detta ärende? *</legend>{[["yes","Ja"],["no","Nej"]].map(([value,label])=><label className="flex min-h-11 items-center gap-2" key={value}><input required type="radio" name="masterKey" value={value} checked={values.masterKey===value} onChange={()=>set("masterKey",value)}/>{label}</label>)}{error("masterKey")}</fieldset>
      {textarea("description","Beskriv vad som är fel *",true,4000)}
    </>:<>
      <input type="hidden" name="listingSlug" value={listingSlug}/>
      {listingTitle&&<p className="rounded-lg bg-brand-50 p-3">Intresse för: {listingTitle}</p>}
      {select("city","Önskad ort *",["","Vadstena","Skänninge","Boxholm","Valfri ort"])}
      {select("rooms","Önskat antal rum",["","1","2","3","4","5+"])}
      {input("maxRent","Högsta månadshyra (kr)",{type:"number",min:0,max:1000000})}
      {input("moveIn","När vill du flytta in? (t.ex. mars eller flexibel)",{maxLength:40})}
      {input("householdSize","Antal personer",{type:"number",min:1,max:30})}
      {textarea("wishes","Övriga önskemål",false,2000)}
      <p className="text-sm text-stone-600">En intresseanmälan är inte en reservation eller garanti om bostad eller köplats.</p>
    </>}
    <p className="text-sm text-stone-600">Vi använder uppgifterna för att hantera din anmälan. Läs vår <Link href="/integritetspolicy" className="underline">integritetspolicy</Link>. Ta inte med personnummer eller känsliga uppgifter i din beskrivning.</p>
    </fieldset>
    <button type="submit" disabled={pending || checking || recovered?.status === "error"} className="btn-primary w-full sm:w-auto">{pending?"Skickar…":kind==="maintenance"?"Skicka felanmälan":"Skicka intresseanmälan"}</button>
    {recovery && !checking && <button type="button" className="btn-secondary" onClick={startNewIntake}>{startNewLabel}</button>}
  </form>;
}
