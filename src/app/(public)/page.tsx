import { Suspense } from "react";
import { HomeHeroPhotos } from "@/components/HomeHeroPhotos";
import { QueryForm } from "@/components/QueryForm";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { getBranding } from "@/lib/branding";
import { ListingCard, type ListingWithUnit } from "@/components/ListingCard";
import {
  listFavoriteListingIds,
  listUpcomingUnits,
  searchPublicListings,
} from "@/lib/repositories/public-catalog";

export const dynamic = "force-dynamic";

async function getHomeData(personId: string | null) {
  const [rentals, commercial, upcoming, featured, favoriteIds] =
    await Promise.all([
      searchPublicListings({ includeTotal: false, category: "RENTAL", perPage: 6 }),
      searchPublicListings({ includeTotal: false, category: "COMMERCIAL", perPage: 3 }),
      listUpcomingUnits(4),
      searchPublicListings({ includeTotal: false, categories: ["RENTAL", "COMMERCIAL"], featured: true, perPage: 3 }),
      personId
        ? listFavoriteListingIds(personId)
        : Promise.resolve(new Set<string>()),
    ]);
  return {
    rentals: rentals.items,
    commercial: commercial.items,
    upcoming,
    featured: featured.items,
    favoriteIds,
  };
}

function Section({
  id,
  title,
  moreHref,
  moreLabel,
  listings,
  favoriteIds,
}: {
  id: string;
  title: string;
  moreHref: string;
  moreLabel: string;
  listings: ListingWithUnit[];
  favoriteIds: Set<string>;
}) {
  if (listings.length === 0) return null;
  return (
    <section aria-labelledby={id} className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 id={id} className="text-xl font-bold text-stone-900 sm:text-2xl">
          {title}
        </h2>
        <div className="flex flex-wrap gap-3">
          <Link href={moreHref} className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 hover:underline">{moreLabel} →</Link>
          {id === "featured" && <Link href="/lokaler" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 hover:underline">Alla lokaler →</Link>}
        </div>
      </div>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {listings.map((l) => (
          <ListingCard key={l.id} listing={l} isFavorite={favoriteIds.has(l.id)} />
        ))}
      </div>
    </section>
  );
}

// Both categories use the same publishedAt/id order. Their first 6 and 3
// already cover the combined top 3 before deduplication.
async function HomeListings() {
  const user = await getCurrentUser();
  const data = await getHomeData(user?.personId ?? null);
  const seen = new Set<string>();
  const unique = (items: ListingWithUnit[]) => items.filter(item => { if(seen.has(item.id)) return false; seen.add(item.id); return true; });
  const featured = unique(data.featured as ListingWithUnit[]), rentals = unique(data.rentals as ListingWithUnit[]), commercial = unique(data.commercial as ListingWithUnit[]);

  return (
    <>
      <Section
        id="featured"
        title="Utvalda bostäder och lokaler"
        moreHref="/lediga-objekt?featured=1"
        moreLabel="Se alla utvalda annonser"
        listings={featured}
        favoriteIds={data.favoriteIds}
      />
      {data.rentals.length === 0 && <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6"><h2 className="text-xl font-bold">Lediga bostäder</h2><p className="mt-2 text-stone-600">Just nu finns inga bostadsannonser hos oss. <Link className="min-w-11 inline-flex min-h-11 max-w-full items-center font-semibold text-brand-700 underline" href="/intresseanmalan">Gör en intresseanmälan</Link>.</p></section>}
      <Section
        id="uthyrning"
        title="Lediga bostäder"
        moreHref="/lediga-bostader"
        moreLabel="Alla lediga bostäder"
        listings={rentals}
        favoriteIds={data.favoriteIds}
      />
      <Section
        id="lokaler"
        title="Lediga lokaler"
        moreHref="/lokaler"
        moreLabel="Alla lokaler"
        listings={commercial}
        favoriteIds={data.favoriteIds}
      />

      {/* Kommande objekt */}
      {data.upcoming.length > 0 && (
        <section aria-labelledby="kommande" className="bg-white">
          <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
            <h2 id="kommande" className="mb-5 text-xl font-bold text-stone-900 sm:text-2xl">
              Snart ledigt
            </h2>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {data.upcoming.map((u) => {
                const day = u.availableFrom?.slice(0, 10);
                return <li key={u.id} className="card p-4">
                  <p className="font-semibold text-stone-900">{u.address}</p>
                  <p className="text-sm text-stone-500">{u.city}</p>
                  <p className="mt-2 text-sm text-stone-600">
                    {u.rooms != null ? `${Number(u.rooms)} rum · ` : ""}
                    {u.livingArea != null ? `${Number(u.livingArea)} m²` : ""}
                  </p>
                  <p className="mt-1 text-sm font-medium text-brand-700">
                    {day ? <>Ledigt från <time dateTime={day}>{day}</time></> : "Datum för tillträde är ännu inte bestämt"}
                  </p>
                </li>;
              })}
            </ul>
            <p className="mt-4 text-sm text-stone-500">
              Se <Link href="/lediga-bostader" className="min-w-11 inline-flex min-h-11 max-w-full items-center font-medium text-brand-700 underline">lediga bostäder</Link>{" "}
              för att se våra aktuella bostadsannonser och spara din sökning.
            </p>
          </div>
        </section>
      )}

    </>
  );
}

export default function HomePage() {
  const brand = getBranding();
  return (
    <>
      {/* Hero med sökfunktion */}
      <section className="relative isolate bg-brand-950 text-white">
        <HomeHeroPhotos />
        <div className="relative mx-auto max-w-7xl px-4 pb-32 pt-16 sm:px-6 sm:pb-32 sm:pt-24">
          <div className="max-w-2xl">
            <h1 className="text-3xl font-extrabold leading-tight sm:text-5xl">
              Din hyresvärd i Östergötland
            </h1>
            <div className="mt-5 space-y-3 text-lg leading-relaxed text-brand-100">
              <p>
                Vi på FaddeBo förvaltar bostäder och lokaler i Vadstena, Boxholm och Skänninge. Vi vill att du ska trivas hos oss. Därför arbetar vi med trygghet, energieffektiva fastigheter och personlig service.
              </p>

            </div>
          </div>
          <QueryForm
            action="/lediga-bostader"
            className="mt-8 flex max-w-2xl flex-col gap-3 rounded-2xl bg-white p-3 shadow-lg sm:flex-row"
            role="search"
            aria-label="Sök bostäder"
          >
            <label htmlFor="hero-q" className="sr-only">
              Sök efter ort, område eller adress
            </label>
            <input
              id="hero-q"
              name="q"
              type="search"
              placeholder="Sök på ort, område eller adress …"
              className="input flex-1 border-0 shadow-none"
            />
            <button type="submit" className="btn-primary sm:px-8">
              Sök bostad
            </button>
          </QueryForm>
          <div className="mt-6 flex flex-wrap gap-3 text-sm">
            <Link href="/lediga-bostader" className="inline-flex min-h-11 items-center rounded-full bg-white/10 px-4 py-1.5 font-medium hover:bg-white/20">
              Se lediga bostäder
            </Link>
            <Link href="/intresseanmalan" className="inline-flex min-h-11 items-center rounded-full bg-white/10 px-4 py-1.5 font-medium hover:bg-white/20">
              Gör en intresseanmälan
            </Link>
          </div>
        </div>
      </section>

      {/* Snabblänkar */}
      <section aria-label="Snabblänkar" className="border-b border-stone-200 bg-white">
        <div className="mx-auto grid max-w-7xl gap-4 px-4 py-6 sm:grid-cols-3 sm:px-6">
          <Link href="/felanmalan" className="card flex items-center gap-4 p-4 transition hover:shadow-md">
            <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-500/20 text-accent-600">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="m14.7 6.3 3 3L8 19H5v-3l9.7-9.7ZM16 5l1.6-1.6a1.5 1.5 0 0 1 2.1 0l.9.9a1.5 1.5 0 0 1 0 2.1L19 8l-3-3Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/></svg>
            </span>
            <span>
              <span className="block font-semibold text-stone-900">Felanmälan</span>
              <span className="block text-sm text-stone-500">Anmäl fel i ditt boende</span>
            </span>
          </Link>
          <Link href="/intresseanmalan" className="card flex items-center gap-4 p-4 transition hover:shadow-md">
            <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-700">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg>
            </span>
            <span>
              <span className="block font-semibold text-stone-900">Intresseanmälan</span>
              <span className="block text-sm text-stone-500">Berätta hur och var du vill bo</span>
            </span>
          </Link>
          <Link href="/lediga-bostader" className="card flex items-center gap-4 p-4 transition hover:shadow-md">
            <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-700">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M3 11 12 4l9 7M5 9.5V20h5v-6h4v6h5V9.5" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/></svg>
            </span>
            <span>
              <span className="block font-semibold text-stone-900">Sök bostad</span>
              <span className="block text-sm text-stone-500">Hitta och ansök om din nästa bostad</span>
            </span>
          </Link>
        </div>
      </section>

      <Suspense fallback={<div role="status" className="mx-auto min-h-40 max-w-7xl px-4 py-10 text-stone-600">Hämtar annonser …</div>}>
        <HomeListings />
      </Suspense>

      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6"><h2 className="text-2xl font-bold">Här finns våra fastigheter</h2><div className="mt-5 grid gap-4 sm:grid-cols-3">{["Vadstena", "Skänninge", "Boxholm"].map(city => <Link key={city} className="card p-5 font-semibold text-brand-800 hover:underline" href={"/lediga-bostader?city=" + encodeURIComponent(city)}>{city} →</Link>)}</div><Link className="mt-5 inline-flex min-h-11 items-center font-semibold text-brand-700 underline" href="/vara-fastigheter">Se våra fastigheter</Link></section>
      <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6"><h2 className="text-2xl font-bold">För dig som bor hos oss</h2><div className="mt-5 flex flex-wrap gap-3"><Link className="btn-secondary" href="/boenderegler">Boenderegler</Link><Link className="btn-secondary" href="/felanmalan">Felanmälan</Link><Link className="btn-secondary" href="/mina-sidor">Mina sidor</Link></div></section>
      {/* Om oss + FAQ */}
      <section aria-labelledby="om-oss" className="bg-brand-50">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 lg:grid-cols-2">
          <div>
            <h2 id="om-oss" className="text-2xl font-bold text-stone-900">
              Om {brand.brandName}
            </h2>
            <p className="mt-4 leading-relaxed text-stone-600">
              Under namnet {brand.brandName} förvaltar vi {brand.legalName}s fastigheter.
              Vi förvaltar bostäder och lokaler i Vadstena, Boxholm och Skänninge
              med fokus på trygga hem, låg energianvändning och personlig service.
            </p>
            <p className="mt-3 leading-relaxed text-stone-600">
              Som hyresgäst har du dina avtal och tillgängliga fakturor samlade på Mina sidor.
              Där kan du också göra en felanmälan och följa ditt ärende. Söker du bostad kan du
              skapa en profil, spara favoriter och följa dina ansökningar. Du kan också <Link href="/felanmalan" className="min-w-11 inline-flex min-h-11 max-w-full items-center font-medium text-brand-700 underline">felanmäla</Link> eller <Link href="/intresseanmalan" className="min-w-11 inline-flex min-h-11 max-w-full items-center font-medium text-brand-700 underline">anmäla bostadsintresse</Link> utan konto.
            </p>
            <Link href="/kontakt" className="btn-primary mt-6">
              Kontakta oss
            </Link>
          </div>
          <div>
            <h2 className="text-2xl font-bold text-stone-900">Vanliga frågor</h2>
            <dl className="mt-4 space-y-4">
              <div className="card p-4">
                <dt className="font-semibold text-stone-900">Hur ansöker jag om en lägenhet?</dt>
                <dd className="mt-1 text-sm text-stone-600">
                  Skapa ett konto, öppna annonsen och klicka på &quot;Ansök&quot;. Du kan
                  ansöka även om du redan hyr en bostad hos oss. Ange då gärna att
                  du vill byta bostad inom FaddeBo, så kallad intern omflyttning. Vill du bara berätta vad du söker? <Link href="/intresseanmalan" className="min-w-11 inline-flex min-h-11 max-w-full items-center font-medium text-brand-700 underline">Gör en intresseanmälan utan konto.</Link>
                </dd>
              </div>
              <div className="card p-4">
                <dt className="font-semibold text-stone-900">Var hittar jag mina fakturor?</dt>
                <dd className="mt-1 text-sm text-stone-600">
                  Logga in på Mina sidor och välj Mina fakturor. Där hittar du de fakturor som finns tillgängliga för ditt konto.
                </dd>
              </div>
              <div className="card p-4">
                <dt className="font-semibold text-stone-900">Hur säger jag upp mitt avtal?</dt>
                <dd className="mt-1 text-sm text-stone-600">
                  Logga in på Mina sidor, öppna ditt avtal och välj &quot;Säg upp
                  avtal&quot;. Du får då se det tidigaste utflyttningsdatumet,
                  som beräknas automatiskt utifrån din uppsägningstid.
                </dd>
              </div>
            </dl>
            <Link href="/vanliga-fragor" className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 hover:underline">
              Fler vanliga frågor →
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
