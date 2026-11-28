import Link from "next/link";
import { searchListings, type ListingSearchParams } from "@/lib/services/listings";
import { ListingCard, type ListingWithUnit } from "@/components/ListingCard";
import { getCurrentUser } from "@/lib/auth";
import {
  listFavoriteListingIds,
  listPublishedCities,
} from "@/lib/repositories/public-catalog";
import type { ListingCategory } from "@/lib/database-types";
import { describeSavedSearch, normalizeSavedSearch, savedSearchHref } from "@/lib/saved-search";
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
  const isMixedCatalog = basePath === "/lediga-objekt";
  const hasHousingFilters = !isCommercial && !isParking && !isMixedCatalog;
  const criteria = normalizeSavedSearch({
    ...searchParams,
    basePath,
    moveIn: moveInBefore ? moveInValue : undefined,
  });
  const searchHref = savedSearchHref(criteria);

  const params: ListingSearchParams = {
    q: str(criteria.q),
    category,
    categories: isMixedCatalog ? ["RENTAL", "COMMERCIAL"] : undefined,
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
    page: typeof searchParams.page === "string" && /^[1-9]\d{0,5}$/.test(searchParams.page) ? Number(searchParams.page) : 1,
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
    !hasHousingFilters ? commonCheckboxes : [...commonCheckboxes, ...housingCheckboxes];
  const hasAdditionalFilters = Object.keys(criteria).some((key) => !["basePath", "q", "city", "sort"].includes(key));
  const activeFilters = Object.entries(criteria).filter(([key]) => !["basePath", "sort"].includes(key));
  const hasFilters = activeFilters.length > 0;
  const pageOutOfRange = result.items.length === 0 && result.total > 0;
  const invalidRange = isSale
    ? params.priceMin !== undefined && params.priceMax !== undefined && params.priceMin > params.priceMax
    : params.rentMin !== undefined && params.rentMax !== undefined && params.rentMin > params.rentMax;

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
                {params.city && !cities.includes(params.city) && <option value={params.city}>{params.city}</option>}
                {cities.map((city) => (
                  <option key={city} value={city}>{city}</option>
                ))}
              </select>
            </div>
            <details open={hasAdditionalFilters} className="rounded-lg border border-stone-200">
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
                  {hasHousingFilters && (
                    <div>
                      <label htmlFor="floorMin" className="label">Lägsta våning</label>
                      <input id="floorMin" name="floorMin" type="number" defaultValue={params.floorMin ?? ""} className="input" />
                    </div>
                  )}
                  {!isParking && <div>
                    <label htmlFor="areaMin" className="label">{isMixedCatalog ? "Minsta yta (m²)" : isCommercial ? "Minsta lokalarea (m²)" : "Minsta boyta (m²)"}</label>
                    <input id="areaMin" name="areaMin" type="number" min="0" defaultValue={params.livingAreaMin ?? ""} className="input" />
                  </div>}
                </div>
                {hasHousingFilters && <div><label htmlFor="floorMin" className="label">Lägsta våning</label><input id="floorMin" name="floorMin" type="number" step="1" defaultValue={params.floorMin ?? ""} className="input" /></div>}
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
                      <label key={c.name} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-stone-700">
                        <input
                          type="checkbox"
                          name={c.name}
                          value="1"
                          defaultChecked={bool(criteria[c.name]) === true}
                          className="h-5 w-5 shrink-0 rounded border-stone-300 text-brand-700"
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
            {invalidRange && <p role="status" className="form-error">Från-beloppet är högre än till-beloppet. Ändra intervallet för att hitta objekt.</p>}
            <div className="flex gap-2">
              <button type="submit" className="btn-primary flex-1">Filtrera</button>
              <a href={basePath} className="btn-secondary">Rensa</a>
            </div>
          </form>
          {user?.personId && (
            <SaveSearchButton key={searchHref} criteria={criteria} initiallySaved={initiallySaved} />
          )}
        </aside>

        {/* Resultat */}
        <section aria-label="Sökresultat" className="min-w-0">
          {hasFilters && <div className="mb-4"><h2 className="sr-only">Valda sökfilter</h2><ul aria-label="Valda sökfilter" className="flex flex-wrap gap-2">{activeFilters.map(([key, value]) => {
            const remaining = { ...criteria };
            delete remaining[key];
            const label = describeSavedSearch({ basePath, [key]: value });
            return <li key={key} className="max-w-full"><a href={savedSearchHref(remaining)} aria-label={`Ta bort filter: ${label}`} className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-900 hover:bg-brand-100"><span className="break-words [overflow-wrap:anywhere]">{label}</span><span aria-hidden="true" className="shrink-0">×</span></a></li>;
          })}</ul></div>}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            {result.total > 0 && (
              <p className="text-sm text-stone-600" role="status">{result.total} objekt hittades.</p>
            )}
            <form method="GET" action={basePath} className="flex max-w-full flex-wrap items-center gap-2">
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
                className="input min-w-0 w-auto py-1.5"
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
              <button type="submit" className="btn-secondary py-1.5">Sortera</button>
            </form>
          </div>

          {result.total > 0 && result.page > result.totalPages ? (
            <div className="card space-y-3 p-6">
              <p role="status">Den här resultatsidan finns inte längre.</p>
              <Link href={searchHref} className="btn-secondary">Visa första resultatsidan</Link>
            </div>
          ) : result.items.length === 0 ? (
            <div className="card flex flex-col items-center gap-3 p-6 text-center sm:p-12">
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" className="text-stone-300" aria-hidden="true">
                <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="1.6" />
                <path d="m16 16 5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
              <p role="status" className="font-semibold text-stone-700">{pageOutOfRange ? "Den här resultatsidan finns inte" : hasFilters ? "Inga objekt matchade din sökning" : "Inga lediga objekt just nu"}</p>
              <p className="max-w-sm text-sm text-stone-500">
                {pageOutOfRange ? "Sökningen har färre sidor. Gå till första sidan för att se resultaten." : hasFilters
                  ? "Prova att bredda sökningen eller rensa filtren."
                  : category === "RENTAL" ? "Det finns inga publicerade bostäder just nu." : "Det finns inga publicerade annonser i kategorin just nu."}
              </p>
              {pageOutOfRange ? <a href={pageHref(1)} className="btn-primary">Till första resultatsidan</a> : hasFilters && <a href={basePath} className="btn-secondary">Rensa alla filter</a>}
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
                <a href={pageHref(Math.min(result.page - 1, result.totalPages))} className="btn-secondary min-h-11">
                  Föregående
                </a>
              )}
              {pageNumbers.map((page) => (
                <a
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
                </a>
              ))}
              {result.page < result.totalPages && (
                <a href={pageHref(result.page + 1)} className="btn-secondary min-h-11">
                  Nästa
                </a>
              )}
            </nav>
          )}
        </section>
      </div>
    </div>
  );
}
