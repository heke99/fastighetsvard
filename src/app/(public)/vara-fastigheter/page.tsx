import Link from "next/link";
import { ListingPhoto } from "@/components/ListingPhoto";
import { getBranding } from "@/lib/branding";
import { groupPropertiesByAddress } from "@/lib/property-address-groups";
import { listPublicProperties } from "@/lib/repositories/public-catalog";

export const metadata = { title: "Våra fastigheter" };
export const dynamic = "force-dynamic";

export default async function PropertiesPage() {
  const brand = getBranding();
  const groups = groupPropertiesByAddress(await listPublicProperties());

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <h1 className="text-2xl font-bold text-stone-900 sm:text-3xl">Våra fastigheter</h1>
      <p className="mt-1 max-w-2xl text-stone-500">
        {brand.brandName} förvaltar {brand.legalName}s fastigheter i
        Östergötland. Lär känna våra fastigheter, se bilder och hitta vad som finns ledigt.
      </p>
      {groups.length === 0 ? (
        <div className="card mt-8 p-12 text-center text-stone-500">
          Här kommer vi att visa mer information om våra fastigheter.
        </div>
      ) : (
        <ul className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {groups.map(({ key, properties }) => (
            <li key={key} className="card overflow-hidden">
              <h2 className="border-b border-stone-200 px-4 py-3 font-semibold text-stone-900">
                {[properties[0].address, properties[0].city].filter(Boolean).join(", ") || properties[0].name}
              </h2>
              {properties.length > 1 && <p className="px-4 pt-3 text-sm text-stone-700">{properties.length} fastigheter visas på den här adressen. Se namn och uppgifter nedan.</p>}
              <ul className="divide-y divide-stone-200">
                {properties.map((p) => (
                  <li key={p.id}>
                    {p.photoUrl && (
                      <div className="relative aspect-video overflow-hidden bg-stone-100">
                        <ListingPhoto src={p.photoUrl} alt={`Foto av ${p.name}`} sizes="(min-width: 1024px) 33vw, 100vw" className="object-cover" />
                      </div>
                    )}
                    <div className="p-4">
                      <h3 className="font-semibold text-stone-900">{p.name}</h3>
                      <dl className="mt-3 flex flex-wrap gap-x-4 text-sm text-stone-600">
                        {p.yearBuilt && (
                          <div><dt className="sr-only">Byggnadsår</dt><dd>Byggt {p.yearBuilt}</dd></div>
                        )}
                        {p.energyClass && (
                          <div><dt className="sr-only">Energiklass</dt><dd>Energiklass {p.energyClass}</dd></div>
                        )}
                        <div><dt className="sr-only">Antal objekt</dt><dd>{p.unitCount} objekt</dd></div>
                      </dl>
                      <Link href={`/vara-fastigheter/${encodeURIComponent(p.id)}`}
                        className="relative mt-3 flex min-h-11 items-center text-sm font-semibold text-brand-700 underline">
                        Se vad som finns ledigt <span className="sr-only">i {p.name}</span>
                      </Link>
                      {p.status === "UNDER_RENOVATION" && (
                        <span className="badge mt-3 bg-accent-500/20 text-stone-800">Renoveras</span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
