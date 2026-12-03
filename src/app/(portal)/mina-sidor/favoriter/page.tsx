import Link from "next/link";
import { redirect } from "next/navigation";
import { FavoriteButton } from "@/components/FavoriteButton";
import { getCurrentUser } from "@/lib/auth";
import { ListingCard, type ListingWithUnit } from "@/components/ListingCard";
import { AdminPagination, parseAdminPage } from "@/components/admin/AdminPagination";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { listPortalFavorites } from "@/lib/repositories/public-catalog";

export const metadata = { title: "Mina favoriter" };

export default async function FavoritesPage({ searchParams }: { searchParams: Promise<{ sida?: string | string[] }> }) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.personId) redirect("/logga-in");

  const page = parseAdminPage((await searchParams).sida);
  const { listings, unavailable, total } = await listPortalFavorites(user.personId, page);
  const lastPage = Math.max(1, Math.ceil(total / DEFAULT_PAGE_SIZE));
  if (page > lastPage) redirect(`/mina-sidor/favoriter?sida=${lastPage}`);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-stone-900">Mina favoriter</h1>
        <p className="mt-1 text-stone-500">Annonser du har sparat.</p>
      </header>
      {listings.length === 0 && unavailable.length === 0 ? (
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
      {unavailable.length > 0 && (
        <section aria-label="Otillgängliga favoriter" className="space-y-3">
          <h2 className="text-lg font-semibold text-stone-900">Otillgängliga favoriter</h2>
          <ul className="space-y-2">
            {unavailable.map(({ id, label }) => (
              <li key={id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  {label && <p className="font-semibold text-stone-900">{label}</p>}
                  <p className="text-stone-600">Annonsen är inte tillgänglig just nu.</p>
                </div>
                <FavoriteButton listingId={id} listingHref="/mina-sidor/favoriter" initialFavorite removeOnly />
              </li>
            ))}
          </ul>
        </section>
      )}
      <AdminPagination page={page} total={total} />
    </div>
  );
}
