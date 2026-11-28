import Link from "next/link";
import { searchListings, type ListingSearchParams } from "@/lib/services/listings";
import { ListingCard, type ListingWithUnit } from "@/components/ListingCard";
import { getCurrentUser } from "@/lib/auth";
import {
  listFavoriteListingIds,
  listPublishedCities,
} from "@/lib/repositories/public-catalog";
import type { ListingCategory } from "@/lib/database-types";
import { normalizeSavedSearch, savedSearchHref } from "@/lib/saved-search";
import { hasMySavedSearch } from "@/lib/repositories/portal-records";
import { SaveSearchButton } from "./SaveSearchButton";

export interface SearchPageProps {
  title: string;
  description: string;
  category?: ListingCategory;
  basePath: string;
  searchParams: Record<string, string | string[] | undefined>;
}

function str(v: string | string[] | undefined): string | undefined {
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

function num(v: string | string[] | undefined): number | undefined {
  const s = str(v);
  if (!s) return undefined;
  const n = parseFloat(s);
  return isFinite(n) ? n : undefined;
}

function bool(v: string | string[] | undefined): boolean | undefined {
  return str(v) === "1" ? true : undefined;
}

function endOfDate(value: string | undefined): Date | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T23:59:59.999Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return undefined;
  return date;
}

export async function ListingSearchPage({
  title,
  description,
  category,
  basePath,
  searchParams,
}: SearchPageProps) {
  const user = await getCurrentUser();
  const moveInValue = str(searchParams.moveIn);
  const moveInBefore = endOfDate(moveInValue);
  const isCommercial = category === "COMMERCIAL";
  const isParking = category === "PARKING";
  const hasHousingFilters = !isCommercial && !isParking;
  const criteria = normalizeSavedSearch({
    ...searchParams,
    basePath,
    moveIn: moveInBefore ? moveInValue : undefined,
  });
  const searchHref = savedSearchHref(criteria);

  const params: ListingSearchParams = {
    q: str(criteria.q),
    category,
    city: str(criteria.city),
    area: str(criteria.area),
    rentMin: num(criteria.rentMin),
    rentMax: num(criteria.rentMax),
    priceMin: num(criteria.priceMin),
    priceMax: num(criteria.priceMax),
    roomsMin: num(criteria.rooms),
    livingAreaMin: num(criteria.areaMin),
    floorMin: num(criteria.floorMin),
    elevator: bool(criteria.elevator),
    balcony: bool(criteria.balcony),
    patio: bool(criteria.patio),
    furnished: bool(criteria.furnished),
    accessible: bool(criteria.accessible),
    pets: bool(criteria.pets),
    parking: bool(criteria.parking),
    storage: bool(criteria.storage),
    shortTerm: bool(criteria.shortTerm),
    student: bool(criteria.student),
    senior: bool(criteria.senior),
    moveInBefore: endOfDate(criteria.moveIn),
    sort: (str(criteria.sort) as ListingSearchParams["sort"]) ?? "latest",
    page: num(searchParams.page) ?? 1,
  };

  const [result, cities, favorites, initiallySaved] = await Promise.all([
    searchListings(params),
    listPublishedCities(category),
    user?.personId
      ? listFavoriteListingIds(user.personId)
      : Promise.resolve(new Set<string>()),
    user?.personId && user.organizationId ? hasMySavedSearch(user.organizationId,user.personId,criteria) : Promise.resolve(false),
  ]);
  const favoriteIds = favorites;
  const isSale = category === "SALE";
  const pageNumbers = [...new Set([1, result.page - 1, result.page, result.page + 1, result.totalPages])]
    .filter((page) => page >= 1 && page <= result.totalPages)
    .sort((left, right) => left - right);

  function pageHref(page: number) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(criteria)) {
      if (key !== "basePath") query.set(key, value);
    }
    query.set("page", String(page));
    return `${basePath}?${query.toString()}`;
  }

  const commonCheckboxes = [
    { name: "elevator", label: "Hiss" },
    { name: "accessible", label: "Tillgänglighetsanpassad" },
    { name: "parking", label: "Parkering" },
    { name: "storage", label: "Förråd" },
    { name: "shortTerm", label: "Korttidsavtal" },
  ];
  const housingCheckboxes = [
    { name: "balcony", label: "Balkong" },
    { name: "patio", label: "Uteplats" },
    { name: "furnished", label: "Möblerad" },
    { name: "pets", label: "Husdjur tillåtna" },
    { name: "student", label: "Studentbostad" },
    { name: "senior", label: "Seniorboende" },
  ];
  const checkboxes = isParking ? commonCheckboxes.filter(({ name }) => name === "accessible" || name === "shortTerm") :
    isCommercial ? commonCheckboxes : [...commonCheckboxes, ...housingCheckboxes];
  const hasAdditionalFilters = Object.keys(criteria).some((key) => !["basePath", "q", "city", "sort"].includes(key));

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <header className="mb-6">
        <h1 className="text-2xl font-bold text-stone-900 sm:text-3xl">{title}</h1>
        <p className="mt-1 text-stone-500">{description}</p>
      </header>

      <div className="grid gap-8 lg:grid-cols-[300px_minmax(0,1fr)]">
        {/* Filter */}
        <aside aria-label="Filtrera sökresultat">
          <form method="GET" action={basePath} className="card space-y-4 p-4">
            <input type="hidden" name="sort" value={params.sort} />
            <div>
              <label htmlFor="q" className="label">Fritextsökning</label>
              <input
                id="q"
                name="q"
                type="search"
                defaultValue={params.q ?? ""}
                placeholder="Ort, område eller adress"
                className="input"
              />
            </div>
            <div>
              <label htmlFor="city" className="label">Ort</label>
              <select id="city" name="city" defaultValue={params.city ?? ""} className="input">
                <option value="">Alla orter</option>
                {cities.map((city) => (
                  <option key={city} value={city}>{city}</option>
                ))}
              </select>
            </div>
            <details className="rounded-lg border border-stone-200">
              <summary className="cursor-pointer px-3 py-2.5 text-sm font-semibold text-stone-700">
                Fler filter{hasAdditionalFilters ? " (valda)" : ""}
              </summary>
              <div className="space-y-4 border-t border-stone-200 p-3">
                <div>
                  <label htmlFor="area" className="label">Område</label>
                  <input id="area" name="area" defaultValue={str(criteria.area) ?? ""} className="input" placeholder="T.ex. Innerstaden" />
                </div>
                {isSale ? (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="priceMin" className="label">Pris från</label>
                      <input id="priceMin" name="priceMin" type="number" min="0" defaultValue={params.priceMin ?? ""} className="input" />
                    </div>
                    <div>
                      <label htmlFor="priceMax" className="label">Pris till</label>
                      <input id="priceMax" name="priceMax" type="number" min="0" defaultValue={params.priceMax ?? ""} className="input" />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="rentMin" className="label">Hyra från</label>
                      <input id="rentMin" name="rentMin" type="number" min="0" defaultValue={params.rentMin ?? ""} className="input" />
                    </div>
                    <div>
                      <label htmlFor="rentMax" className="label">Hyra till</label>
                      <input id="rentMax" name="rentMax" type="number" min="0" defaultValue={params.rentMax ?? ""} className="input" />
                    </div>
                  </div>
                )}
                <div className={hasHousingFilters ? "grid grid-cols-2 gap-2" : undefined}>
                  {hasHousingFilters && (
                    <div>
                      <label htmlFor="rooms" className="label">Minst antal rum</label>
                      <input id="rooms" name="rooms" type="number" min="1" step="0.5" defaultValue={params.roomsMin ?? ""} className="input" />
                    </div>
                  )}
                  <div>
                    <label htmlFor="areaMin" className="label">{isCommercial ? "Minsta lokalarea (m²)" : isParking ? "Minsta yta (m²)" : "Minsta boyta (m²)"}</label>
                    <input id="areaMin" name="areaMin" type="number" min="0" defaultValue={params.livingAreaMin ?? ""} className="input" />
                  </div>
                </div>
                <div>
                  <label htmlFor="moveIn" className="label">Tillträde senast</label>
                  <input
                    id="moveIn"
                    name="moveIn"
                    type="date"
                    defaultValue={moveInBefore ? moveInValue : undefined}
                    aria-describedby={moveInValue && !moveInBefore ? "moveIn-error" : undefined}
                    className="input"
                  />
                </div>
                <fieldset>
                  <legend className="label">Egenskaper</legend>
                  <div className="grid grid-cols-1 gap-1.5">
                    {checkboxes.map((c) => (
                      <label key={c.name} className="flex items-center gap-2 text-sm text-stone-700">
                        <input
                          type="checkbox"
                          name={c.name}
                          value="1"
                          defaultChecked={bool(criteria[c.name]) === true}
                          className="h-4 w-4 rounded border-stone-300 text-brand-700"
                        />
                        {c.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
              </div>
            </details>
            {moveInValue && !moveInBefore && (
              <p id="moveIn-error" role="status" className="form-error">Datumet i söklänken är ogiltigt och har inte använts.</p>
            )}
            <div className="flex gap-2">
              <button type="submit" className="btn-primary flex-1">Filtrera</button>
              <Link href={basePath} className="btn-secondary">Rensa</Link>
            </div>
          </form>
          {user?.personId && (
            <SaveSearchButton key={searchHref} criteria={criteria} initiallySaved={initiallySaved} />
          )}
        </aside>

        {/* Resultat */}
        <section aria-label="Sökresultat">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            {result.total > 0 && (
              <p className="text-sm text-stone-600" role="status">{result.total} objekt hittades.</p>
            )}
            <form method="GET" action={basePath} className="flex items-center gap-2">
              {Object.entries(criteria)
                .filter(([k]) => k !== "basePath" && k !== "sort")
                .map(([k, v]) => (
                  <input key={k} type="hidden" name={k} value={v} />
                ))}
              <label htmlFor="sort" className="text-sm text-stone-600">Sortera:</label>
              <select
                id="sort"
                name="sort"
                defaultValue={params.sort}
                className="input w-auto py-1.5"
              >
                <option value="latest">Senaste</option>
                {isSale ? (
                  <>
                    <option value="price_asc">Pris, lägst först</option>
                    <option value="price_desc">Pris, högst först</option>
                  </>
                ) : (
                  <>
                    <option value="rent_asc">Hyra, lägst först</option>
                    <option value="rent_desc">Hyra, högst först</option>
                  </>
                )}
                <option value="area_desc">{isCommercial ? "Lokalarea, störst först" : isParking ? "Yta, störst först" : "Boyta, störst först"}</option>
                <option value="move_in">Tillträdesdatum</option>
              </select>
              <button type="submit" className="btn-secondary py-1.5">OK</button>
            </form>
          </div>

          {result.items.length === 0 ? (
            <div className="card flex flex-col items-center gap-3 p-12 text-center">
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" className="text-stone-300" aria-hidden="true">
                <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="1.6" />
                <path d="m16 16 5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
              <p role="status" className="font-semibold text-stone-700">Inga objekt matchade din sökning</p>
              <p className="max-w-sm text-sm text-stone-500">
                {hasAdditionalFilters || params.city || params.q
                  ? "Prova att bredda sökningen eller rensa filtren."
                  : category === "RENTAL" ? "Det finns inga publicerade bostäder just nu." : "Det finns inga publicerade annonser i kategorin just nu."}
              </p>
              {!user?.personId && (
                <Link href={`/logga-in?${new URLSearchParams({ next: searchHref })}`} className="btn-secondary">
                  Logga in för att spara sökningen
                </Link>
              )}
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {result.items.map((l) => (
                <ListingCard
                  key={l.id}
                  listing={l as ListingWithUnit}
                  isFavorite={favoriteIds.has(l.id)}
                />
              ))}
            </div>
          )}

          {/* Pagination */}
          {result.totalPages > 1 && (
            <nav aria-label="Sidor" className="mt-8 flex flex-wrap items-center justify-center gap-2">
              {result.page > 1 && (
                <Link href={pageHref(Math.min(result.page - 1, result.totalPages))} className="btn-secondary min-h-11">
                  Föregående
                </Link>
              )}
              {pageNumbers.map((page) => (
                <Link
                  key={page}
                  href={pageHref(page)}
                  aria-label={`Sida ${page}`}
                  aria-current={page === result.page ? "page" : undefined}
                  className={`flex h-11 min-w-11 items-center justify-center rounded-lg px-2 text-sm font-medium ${
                    page === result.page
                      ? "bg-brand-700 text-white"
                      : "bg-white text-stone-700 hover:bg-stone-100"
                  }`}
                >
                  {page}
                </Link>
              ))}
              {result.page < result.totalPages && (
                <Link href={pageHref(result.page + 1)} className="btn-secondary min-h-11">
                  Nästa
                </Link>
              )}
            </nav>
          )}
        </section>
      </div>
    </div>
  );
}
