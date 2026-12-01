import Link from "next/link";
import { notFound } from "next/navigation";
import { ListingPhoto } from "@/components/ListingPhoto";
import { ListingCard } from "@/components/ListingCard";
import { getPublicProperty, searchPublicListings } from "@/lib/repositories/public-catalog";

export const dynamic = "force-dynamic";
export async function generateMetadata({params}:{params:Promise<{id:string}>}){
 const {id}=await params; const property=await getPublicProperty(id);
 if(!property) return {robots:{index:false}};
 return {title:`${property.name} – ${property.city}`,description:`${property.address}, ${property.city}. Se lediga bostäder och lokaler i fastigheten.`,alternates:{canonical:`/vara-fastigheter/${encodeURIComponent(id)}`}};
}

export default async function PublicPropertyPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ sida?: string }>;
}) {
  const { id } = await params;
  const property = await getPublicProperty(id);
  if (!property) notFound();

  const page = Number((await searchParams).sida);
  const results = await searchPublicListings({
    propertyId: id,
    page: Number.isSafeInteger(page) && page >= 1 && page <= 10_000 ? page : 1,
  });
  const path = `/vara-fastigheter/${encodeURIComponent(id)}`;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <Link className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 underline" href="/vara-fastigheter">
        Alla fastigheter
      </Link>
      <h1 className="mt-3 text-3xl font-bold text-stone-900">{property.name}</h1>
      <p className="mt-1 text-stone-600">{property.address}, {property.postalCode} {property.city}</p>
      {property.photoUrl && (
        <div className="relative mt-6 aspect-video max-w-3xl overflow-hidden rounded-xl bg-stone-100">
          <ListingPhoto src={property.photoUrl} alt={`Foto av ${property.name}`} sizes="(min-width: 1024px) 768px, 100vw" className="object-cover" />
        </div>
      )}
      <h2 className="mt-8 text-xl font-semibold text-stone-900">Ledigt i fastigheten</h2>
      {results.total === 0 ? (
        <p className="mt-2 text-stone-600">Just nu har vi inga annonser för den här fastigheten.</p>
      ) : results.items.length === 0 ? (
        <Link href={path} className="mt-2 inline-block text-brand-700 underline">Visa första resultatsidan</Link>
      ) : (
        <>
          <ul className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {results.items.map((listing) => (
              <li key={listing.id}><ListingCard listing={listing as Parameters<typeof ListingCard>[0]["listing"]} showFavorite={false} /></li>
            ))}
          </ul>
          {results.totalPages > 1 && (
            <nav aria-label="Resultatsidor" className="mt-5 flex gap-4 text-brand-700">
              {results.page > 1 && <Link href={`${path}?sida=${results.page - 1}`}>Föregående</Link>}
              {results.page < results.totalPages && <Link href={`${path}?sida=${results.page + 1}`}>Nästa</Link>}
            </nav>
          )}
        </>
      )}
    </div>
  );
}
