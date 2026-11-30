"use client";

import {useState} from "react";
export function GuestLocationFields({properties,units,initialProperty,initialUnit,commonArea,requestedKey,verifiedKey}:{properties:{id:string;label:string}[];units:{id:string;propertyId:string;label:string}[];initialProperty:string;initialUnit:string;commonArea:boolean;requestedKey:boolean;verifiedKey:boolean}){
 const [property,setProperty]=useState(initialProperty);
 const [unit,setUnit]=useState(initialUnit);
 const [verify,setVerify]=useState(verifiedKey);
 return <div className="space-y-3">
  <div><label className="label" htmlFor="guest-property">Rätt fastighet</label><select className="input" id="guest-property" name="propertyId" required value={property} onChange={e=>{setProperty(e.target.value);setUnit("");setVerify(false);}}><option value="">Välj fastighet</option>{properties.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></div>
  {!commonArea&&<div><label className="label" htmlFor="guest-unit">Rätt lägenhet eller lokal</label><select className="input" id="guest-unit" name="unitId" required value={unit} onChange={e=>{setUnit(e.target.value);setVerify(false);}}><option value="">Välj objekt</option>{units.filter(u=>u.propertyId===property).map(u=><option key={u.id} value={u.id}>{u.label}</option>)}</select></div>}
  {!commonArea&&requestedKey&&<label className="flex min-h-11 items-start gap-3"><input className="mt-1 h-5 w-5" type="checkbox" name="verifiedKey" value="yes" checked={verify} disabled={!unit} onChange={e=>setVerify(e.target.checked)}/><span>Jag har kontaktat anmälaren, verifierat att personen har rätt att lämna tillstånd för det valda objektet och bekräftat huvudnyckeltillståndet för just detta ärende.</span></label>}
 </div>;
}
