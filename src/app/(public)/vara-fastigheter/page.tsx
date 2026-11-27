import Link from "next/link";
import { ListingPhoto } from "@/components/ListingPhoto";
import { getBranding } from "@/lib/branding";
import { listPublicProperties } from "@/lib/repositories/public-catalog";

export const metadata = { title: "Våra fastigheter" };
export const dynamic = "force-dynamic";

export default async function PropertiesPage() {
  const brand = getBranding();
  const properties = await listPublicProperties();

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <h1 className="text-2xl font-bold text-stone-900 sm:text-3xl">Våra fastigheter</h1>
      <p className="mt-1 max-w-2xl text-stone-500">
        {brand.brandName} förvaltar {brand.legalName}s fastigheter i
        Östergötland. Här visas fastigheter i vår publika katalog.
      </p>
      {properties.length === 0 ? (
        <div className="card mt-8 p-12 text-center text-stone-500">
          Fastighetsinformation publiceras inom kort.
        </div>
      ) : (
        <ul className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {properties.map((p) => (
            <li key={p.id} className="card overflow-hidden">
              {p.photoUrl && (
                <div className="relative aspect-video overflow-hidden bg-stone-100">
                  <ListingPhoto src={p.photoUrl} alt={`Foto av ${p.name}`} sizes="(min-width: 1024px) 33vw, 100vw" className="object-cover" />
                </div>
              )}
              <div className="p-4">
                <h2 className="font-semibold text-stone-900">{p.name}</h2>
                <p className="text-sm text-stone-500">{p.address}, {p.city}</p>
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
                  className="mt-3 block text-sm font-semibold text-brand-700 underline">
                  Se tillgängliga objekt <span className="sr-only">i {p.name}</span>
                </Link>
                {p.status === "UNDER_RENOVATION" && (
                  <span className="badge mt-3 bg-accent-500/20 text-accent-600">Renoveras</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
