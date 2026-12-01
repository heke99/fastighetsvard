import { randomUUID } from "node:crypto";
import { PublicIntakeForm } from "@/components/PublicIntakeForm";
import { getPublicListingBySlug, listPublicProperties, listPublishedCities } from "@/lib/repositories/public-catalog";
export const metadata = { title: "Intresseanmälan" };
export const dynamic = "force-dynamic";
export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const {objekt}=await searchParams;
  const listing=typeof objekt==="string"&&objekt.length<=200?await getPublicListingBySlug(objekt):null;
  const selected=listing?.category==="RENTAL"?listing:null;
  const [properties,cities]=await Promise.all([listPublicProperties(),listPublishedCities("RENTAL")]);
  const cityOptions=[...new Set([...properties.map(property=>String(property.city??"").trim()),...cities.map(city=>city.trim()),selected?String(selected.unit.city??"").trim():"","Valfri ort"].filter(Boolean))].sort((a,b)=>a.localeCompare(b,"sv-SE"));
  return <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6"><h1 className="text-3xl font-bold">Intresseanmälan</h1><p className="mt-4 text-stone-600">Berätta var och hur du vill bo. Då kan vi kontakta dig när vi har en bostad som passar dina önskemål.</p><PublicIntakeForm kind="interest" operationId={randomUUID()} listingSlug={selected?String(selected.slug):""} listingTitle={selected?String(selected.title):""} initialCity={selected?String(selected.unit.city??""):""} cityOptions={cityOptions}/></div>;
}
