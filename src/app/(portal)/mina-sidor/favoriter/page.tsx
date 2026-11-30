import Link from "next/link";
import { redirect } from "next/navigation";
import { FavoriteButton } from "@/components/FavoriteButton";
import { getCurrentUser } from "@/lib/auth";
import { ListingCard, type ListingWithUnit } from "@/components/ListingCard";
import { listPortalFavorites } from "@/lib/repositories/public-catalog";

export const metadata = { title: "Mina favoriter" };

export default async function FavoritesPage() {
  const user = await getCurrentUser();
  if (!user?.personId) redirect("/logga-in");

  const { listings, unavailableIds } = await listPortalFavorites(user.personId);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-stone-900">Mina favoriter</h1>
        <p className="mt-1 text-stone-500">Annonser du har sparat.</p>
      </header>
      {listings.length === 0 && unavailableIds.length === 0 ? (
        <div className="card p-10 text-center">
          <p className="font-semibold text-stone-700">Du har inga sparade favoriter.</p>
          <Link href="/lediga-bostader" className="btn-primary mt-4">Sök bostad</Link>
        </div>
      ) : listings.length > 0 ? (
        <div className="grid gap-5 sm:grid-cols-2">
          {listings.map((listing) => (
            <ListingCard key={listing.id} listing={listing as ListingWithUnit} isFavorite />
          ))}
        </div>
      ) : null}
      {unavailableIds.length > 0 && (
        <section aria-label="Otillgängliga favoriter" className="space-y-3">
          <h2 className="text-lg font-semibold text-stone-900">Otillgängliga favoriter</h2>
          <ul className="space-y-2">
            {unavailableIds.map((id) => (
              <li key={id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
                <p className="text-stone-600">Annonsen är inte tillgänglig just nu.</p>
                <FavoriteButton listingId={id} listingHref="/mina-sidor/favoriter" initialFavorite removeOnly />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
