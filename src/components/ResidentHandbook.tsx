"use client";

import { useId, useState } from "react";
import Link from "next/link";

type Section = { id:string;title:string;group:string;intro:string;points:readonly string[] };
export function ResidentHandbook({groups,sections}:{groups:readonly string[];sections:readonly Section[]}) {
  const [query,setQuery]=useState("");
  const [opened,setOpened]=useState<string[]>([]);
  const searchId=useId();
  const needle=query.trim().toLocaleLowerCase("sv-SE");
  const visible=sections.filter(s=>!needle||[s.title,s.intro,...s.points].some(text=>text.toLocaleLowerCase("sv-SE").includes(needle)));
  const allOpen=visible.length>0&&visible.every(s=>opened.includes(s.id));
  return <section className="mt-9" aria-labelledby="handbook-heading">
    <h2 id="handbook-heading" className="text-2xl font-bold text-stone-900">Hitta svar om ditt boende</h2>
    <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
      <div className="min-w-0 flex-1"><label className="label" htmlFor={searchId}>Sök i boendehandboken</label><input id={searchId} type="search" className="input" placeholder="Sök exempelvis nycklar, hyra eller tvättstuga" value={query} onChange={e=>setQuery(e.target.value)} maxLength={120}/></div>
      <button className="btn-secondary min-h-11" type="button" disabled={visible.length===0} onClick={()=>setOpened(prev=>allOpen?prev.filter(id=>!visible.some(s=>s.id===id)):[...new Set([...prev,...visible.map(s=>s.id)])])}>{allOpen?"Fäll ihop alla":"Fäll ut alla"}</button>
    </div>
    <p className="mt-2 text-sm text-stone-600" role="status" aria-live="polite">{visible.length} av {sections.length} avsnitt visas.</p>
    {visible.length===0 && <div className="mt-4 rounded-xl border border-stone-200 bg-white p-5"><p>Vi hittar inga avsnitt som matchar din sökning. Prova ett annat ord.</p><button type="button" className="mt-2 min-h-11 font-semibold text-brand-800 underline" onClick={()=>setQuery("")}>Rensa sökning</button></div>}
    {!needle&&<nav className="mt-5 flex flex-wrap gap-2" aria-label="Boendehandbokens delar">{groups.map((group,index)=><a key={group} className="btn-secondary" href={`#handbook-group-${index}`}>{group}</a>)}</nav>}
    {groups.map((group,index)=>{
      const list=visible.filter(s=>s.group===group);
      return list.length>0&&<div key={group} id={`handbook-group-${index}`} className="mt-8 scroll-mt-28">
        <h3 className="mb-3 text-lg font-bold text-brand-900">{group}</h3>
        <div className="space-y-2">{list.map(s=><details key={s.id} id={`regel-${s.id}`} open={opened.includes(s.id)} onToggle={event=>{const isOpen=event.currentTarget.open;setOpened(prev=>isOpen?(prev.includes(s.id)?prev:[...prev,s.id]):prev.filter(id=>id!==s.id));}} className="group rounded-xl border border-stone-200 bg-white open:border-brand-300">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-4 text-base font-semibold text-stone-900 marker:content-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 sm:px-5">
            <span>{s.title}</span><span aria-hidden="true" className="shrink-0 text-xl text-brand-700 transition-transform motion-reduce:transition-none group-open:rotate-180">⌄</span>
          </summary>
          <div className="border-t border-stone-100 px-4 pb-5 pt-4 leading-relaxed text-stone-700 sm:px-5"><p>{s.intro}</p><ul className="mt-3 list-disc space-y-3 pl-5">{s.points.map(point=><li key={point}>{point}</li>)}</ul>
            {["fel","vatten","brand","ventilation","skadedjur","el"].includes(s.id)&&<Link href="/felanmalan" className="mt-4 inline-flex min-h-11 items-center font-semibold text-brand-800 underline">Gör en felanmälan</Link>}
            {["nycklar","andrahandsuthyrning","renovering","rattigheter"].includes(s.id)&&<Link href="/kontakt" className="mt-4 inline-flex min-h-11 items-center font-semibold text-brand-800 underline">Kontakta FaddeBo</Link>}
            {["hyra","inflyttning","utflyttning"].includes(s.id)&&<Link href="/mina-sidor" className="mt-4 inline-flex min-h-11 items-center font-semibold text-brand-800 underline">Öppna Mina sidor</Link>}
          </div>
        </details>)}</div>
      </div>;
    })}
  </section>;
}
