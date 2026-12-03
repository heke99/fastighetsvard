import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { updateInterest } from "./actions";

export const metadata={title:"Intresseanmälningar"};
export const dynamic="force-dynamic";
const labels:Record<string,string>={NEW:"Ny",CONTACTED:"Kontaktad",VIEWING:"Visning planerad",ARCHIVED:"Arkiverad"};
export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const user=await getCurrentUser({ onUnavailable: "throw" });
 if(!user?.organizationId||!hasPermission(user.permissions,"applications","read"))redirect("/admin");
 const sp=await searchParams;
 const page=typeof sp.sida==="string"?Math.max(1,Math.min(100000,Math.floor(Number(sp.sida)||1))):1;
 const status=typeof sp.status==="string"&&Object.hasOwn(labels,sp.status)?sp.status:"";
 const city=typeof sp.city==="string"&&["Vadstena","Skänninge","Boxholm","Valfri ort"].includes(sp.city)?sp.city:"";
 const budget=typeof sp.budget==="string"&&/^\d{1,7}$/.test(sp.budget)&&Number(sp.budget)<=1000000?sp.budget:"";
 const moveIn=typeof sp.moveIn==="string"?sp.moveIn.trim().slice(0,40):"";
 const rooms=typeof sp.rooms==="string"&&["1","2","3","4","5+"].includes(sp.rooms)?sp.rooms:"";
 let query=(await createServerSupabaseClient()).from("PublicIntake").select("id,name,email,phone,city,rooms,maxRent,moveIn,householdSize,wishes,listingId,status,note,createdAt,updatedAt",{count:"exact"}).eq("organizationId",user.organizationId).eq("kind","interest");
 if(status)query=query.eq("status",status);if(city)query=query.eq("city",city);if(rooms)query=query.eq("rooms",rooms);if(budget)query=query.gte("maxRent",Number(budget));if(moveIn)query=query.ilike("moveIn","%"+moveIn.replace(/[\\%_]/g,c=>"\\"+c)+"%");
 const {data,error,count}=await query.order("createdAt",{ascending:false}).order("id").range((page-1)*25,page*25-1);
 if(error&&error.code!=="PGRST103")throw new Error("Intresseanmälningarna kunde inte hämtas.");
 const canUpdate=hasPermission(user.permissions,"applications","update");
 const href=(p:number)=>"/admin/intresseanmalningar?"+new URLSearchParams({status,city,rooms,budget,moveIn,sida:String(p)});
 return <div className="space-y-5"><h1 className="text-2xl font-bold">Intresseanmälningar</h1><p className="text-stone-600">Här samlas intresseanmälningar från bostadssökande på webbplatsen. De är inte bindande ansökningar.</p>{sp.error==="1"&&<p role="alert" className="text-red-800">Ändringen kunde inte sparas. Kontrollera aktuell version och försök igen.</p>}{sp.saved==="1"&&<p role="status" className="text-brand-800">Ändringen sparades.</p>}
 <form className="card flex flex-wrap items-end gap-3 p-4"><div><label htmlFor="status" className="label">Status</label><select id="status" name="status" className="input" defaultValue={status}><option value="">Alla</option>{Object.entries(labels).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></div><div><label htmlFor="city" className="label">Ort</label><select id="city" name="city" className="input" defaultValue={city}><option value="">Alla</option>{["Vadstena","Skänninge","Boxholm","Valfri ort"].map(v=><option key={v}>{v}</option>)}</select></div><div><label htmlFor="rooms" className="label">Rum</label><select id="rooms" name="rooms" className="input" defaultValue={rooms}><option value="">Alla</option>{["1","2","3","4","5+"].map(v=><option key={v}>{v}</option>)}</select></div><div><label htmlFor="budget" className="label">Budget minst (kr/mån)</label><input id="budget" name="budget" type="number" min="0" max="1000000" defaultValue={budget} className="input"/></div><div><label htmlFor="moveIn" className="label">Inflyttningsönskemål</label><input id="moveIn" name="moveIn" maxLength={40} defaultValue={moveIn} className="input"/></div><button type="submit" className="btn-primary">Filtrera</button><Link className="btn-secondary" href="/admin/intresseanmalningar">Rensa</Link></form>
 <p className="text-sm">{count??0} intresseanmälningar</p>{!(data??[]).length&&<p className="card p-6">Inga intresseanmälningar i urvalet.</p>}
 {(data??[]).map(r=><article key={r.id} className="card space-y-3 p-5 break-words"><div className="flex flex-wrap justify-between gap-2"><h2 className="text-lg font-semibold">{r.name}</h2><span>{labels[r.status]}</span></div><p className="text-sm text-stone-600">{new Date(r.createdAt).toLocaleString("sv-SE",{timeZone:"Europe/Stockholm"})} · {r.city} · {r.rooms||"Valfritt antal"} rum</p><p><a className="underline text-brand-700" href={"mailto:"+r.email}>{r.email}</a> · <a className="underline text-brand-700" href={"tel:"+r.phone.replace(/[^+0-9]/g,"")}>{r.phone}</a></p><dl className="grid gap-2 text-sm sm:grid-cols-2"><div><dt className="font-semibold">Budget</dt><dd>{r.maxRent==null?"Ej angivet":r.maxRent+" kr/mån"}</dd></div><div><dt className="font-semibold">Inflyttning</dt><dd>{r.moveIn||"Ej angivet"}</dd></div><div><dt className="font-semibold">Hushåll</dt><dd>{r.householdSize||"Ej angivet"}</dd></div>{r.listingId&&<div><dt className="font-semibold">Annons</dt><dd><Link className="underline text-brand-700" href={"/admin/annonser?hantera="+encodeURIComponent(r.listingId)}>Öppna annons</Link></dd></div>}</dl>{r.wishes&&<p className="whitespace-pre-wrap">{r.wishes}</p>}
 {canUpdate?<form action={updateInterest} className="space-y-3 border-t pt-3"><input type="hidden" name="id" value={r.id}/><input type="hidden" name="version" value={r.updatedAt}/><div><label className="label" htmlFor={"status-"+r.id}>Handläggning</label><select id={"status-"+r.id} name="status" className="input" defaultValue={r.status}>{Object.entries(labels).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></div><div><label className="label" htmlFor={"note-"+r.id}>Intern anteckning</label><textarea id={"note-"+r.id} name="note" maxLength={4000} defaultValue={r.note} className="input"/></div><button type="submit" className="btn-primary">Spara</button></form>:r.note&&<p className="whitespace-pre-wrap">{r.note}</p>}</article>)}
 <nav className="flex flex-wrap gap-3" aria-label="Sidnavigering">{page>1&&<Link className="btn-secondary" href={href(page-1)}>Föregående</Link>}{(count??0)>page*25&&<Link className="btn-secondary" href={href(page+1)}>Nästa</Link>}</nav></div>;
}
