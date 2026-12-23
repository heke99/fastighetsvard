import { ListingForm, ListingLink, ListingNavigation, ListingResults } from "./ListingNavigation";
import { searchListings, type ListingSearchParams } from "@/lib/services/listings";
import { ListingCard, type ListingWithUnit } from "@/components/ListingCard";
import { getCurrentUser } from "@/lib/auth";
import { sha256 } from "@/lib/crypto";
import {
  listFavoriteListingIds,
  listPublishedCities,
} from "@/lib/repositories/public-catalog";
import type { ListingCategory } from "@/lib/database-types";
import { describeSavedSearchFilter, normalizeSavedSearch, savedSearchHref, validSearchRange } from "@/lib/saved-search";
import { hasMySavedSearch } from "@/lib/repositories/portal-records";
import { GuestSaveSearchLink } from "./GuestSaveSearchLink";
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
    storage: bool(criteria.storage),
    shortTerm: bool(criteria.shortTerm),
    student: bool(criteria.student),
    senior: bool(criteria.senior),
    featured: bool(criteria.featured),
    moveInBefore: endOfDate(criteria.moveIn),
    sort: (str(criteria.sort) as ListingSearchParams["sort"]) ?? "latest",
    page: typeof searchParams.page === "string" && /^[1-9]\d{0,5}$/.test(searchParams.page) ? Number(searchParams.page) : 1,
  };

  const [result, cities, { user, favoriteIds, initiallySaved }] = await Promise.all([
    searchListings(params),
    listPublishedCities(category),
    getCurrentUser().then(async (user) => {
      const [favoriteIds, initiallySaved] = await Promise.all([
        user?.personId ? listFavoriteListingIds(user.personId) : new Set<string>(),
        user?.personId && user.organizationId ? hasMySavedSearch(user.organizationId, user.personId, criteria) : false,
      ]);
      return { user, favoriteIds, initiallySaved };
    }),
  ]);
  const cityOptions = params.city
    ? cities.filter(city => city.toLocaleLowerCase("sv-SE") !== params.city!.toLocaleLowerCase("sv-SE"))
    : cities;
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
    { name: "storage", label: "Förråd" },
    { name: "shortTerm", label: "Korttidsavtal" },
    { name: "featured", label: "Visa endast utvalda annonser" },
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
  const invalidRange = !validSearchRange(criteria);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <header className="mb-6">
        <h1 className="text-2xl font-bold text-stone-900 sm:text-3xl">{title}</h1>
        <p className="mt-1 text-stone-500">{description}</p>
      </header>

      <ListingNavigation>
        {/* Filter */}
        <aside aria-label="Filtrera sökresultat">
          <ListingForm key={`filters-${searchHref}-${result.page}`} action={basePath}>
            <input type="hidden" name="sort" value={params.sort} />
            <div>
              <label htmlFor="q" className="label">Sök på ort, område eller adress</label>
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
                {params.city && <option value={params.city}>{params.city}</option>}
                {cityOptions.map((city) => (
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
                      <input id="priceMin" name="priceMin" type="number" min="0" step="0.01" defaultValue={params.priceMin ?? ""} className="input" />
                    </div>
                    <div>
                      <label htmlFor="priceMax" className="label">Pris till</label>
                      <input id="priceMax" name="priceMax" type="number" min="0" step="0.01" defaultValue={params.priceMax ?? ""} className="input" />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="rentMin" className="label">Hyra från</label>
                      <input id="rentMin" name="rentMin" type="number" min="0" step="0.01" defaultValue={params.rentMin ?? ""} className="input" />
                    </div>
                    <div>
                      <label htmlFor="rentMax" className="label">Hyra till</label>
                      <input id="rentMax" name="rentMax" type="number" min="0" step="0.01" defaultValue={params.rentMax ?? ""} className="input" />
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
                  {!isParking && <div>
                    <label htmlFor="areaMin" className="label">{isMixedCatalog ? "Minsta yta (m²)" : isCommercial ? "Minsta lokalarea (m²)" : "Minsta boyta (m²)"}</label>
                    <input id="areaMin" name="areaMin" type="number" min="0" step="any" defaultValue={params.livingAreaMin ?? ""} className="input" />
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
              <p id="moveIn-error" role="status" className="form-error">Datumet i söklänken är inte giltigt. Välj ett nytt datum om du vill söka efter tillträde.</p>
            )}
            {invalidRange && <p role="status" className="form-error">{Number(criteria.rentMin ?? criteria.priceMin) > Number(criteria.rentMax ?? criteria.priceMax) ? "Det lägsta beloppet är högre än det högsta." : "Ange högst två decimaler."} Ändra beloppen för att fortsätta söka.</p>}
          </ListingForm>
          {user?.personId ? (
            <SaveSearchButton
              key={searchHref}
              criteria={criteria}
              initiallySaved={initiallySaved}
              scope={sha256(JSON.stringify([user.organizationId, user.personId, criteria]))}
            />
          ) : <GuestSaveSearchLink key={searchHref} criteria={criteria} searchHref={searchHref} />}
        </aside>

        {/* Resultat */}
        <ListingResults>
          {hasFilters && <div className="mb-4"><h2 className="sr-only">Valda sökfilter</h2><ul aria-label="Valda sökfilter" className="flex flex-wrap gap-2">{activeFilters.map(([key, value]) => {
            const remaining = { ...criteria };
            delete remaining[key];
            const label = describeSavedSearchFilter(key, value);
            return <li key={key} className="max-w-full"><ListingLink href={savedSearchHref(remaining)} aria-label={`Ta bort filter: ${label}`} className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-900 hover:bg-brand-100"><span className="break-words [overflow-wrap:anywhere]">{label}</span><span aria-hidden="true" className="shrink-0">×</span></ListingLink></li>;
          })}</ul></div>}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            {result.total > 0 && (
              <p className="text-sm text-stone-600" role="status">{result.total} objekt hittades.</p>
            )}
            <ListingForm key={`sort-${searchHref}-${result.page}`} action={basePath} sort>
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
                <option value="area_desc">{isCommercial ? "Lokalarea, störst först" : isParking || isMixedCatalog ? "Yta, störst först" : "Boyta, störst först"}</option>
                <option value="move_in">Tillträdesdatum</option>
              </select>
            </ListingForm>
          </div>

          {result.total > 0 && result.page > result.totalPages ? (
            <div className="card space-y-3 p-6">
              <p role="status">Den här resultatsidan finns inte längre.</p>
              <ListingLink href={searchHref} className="btn-secondary">Till första resultatsidan</ListingLink>
            </div>
          ) : result.items.length === 0 ? (
            <div className="card flex flex-col items-center gap-3 p-6 text-center sm:p-12">
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" className="text-stone-300" aria-hidden="true">
                <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="1.6" />
                <path d="m16 16 5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
              <p role="status" className="font-semibold text-stone-700">{pageOutOfRange ? "Den här resultatsidan finns inte" : hasFilters ? "Inga objekt matchade din sökning" : "Inga lediga objekt just nu"}</p>
              <p className="max-w-sm text-sm text-stone-500">
                {pageOutOfRange ? "Antalet sökresultat har minskat. Gå till första sidan för att se de aktuella annonserna." : hasFilters
                  ? "Prova att bredda sökningen eller rensa filtren."
                  : category === "RENTAL" ? "Just nu har vi inga bostäder annonserade." : "Just nu har vi inga annonser i den här kategorin."}
              </p>
              {pageOutOfRange ? <ListingLink href={pageHref(1)} className="btn-primary">Till första resultatsidan</ListingLink> : hasFilters && <ListingLink href={basePath} resetFilters className="btn-secondary">Rensa alla filter</ListingLink>}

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
                <ListingLink href={pageHref(Math.min(result.page - 1, result.totalPages))} className="btn-secondary min-h-11">
                  Föregående
                </ListingLink>
              )}
              {pageNumbers.map((page) => (
                <ListingLink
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
                </ListingLink>
              ))}
              {result.page < result.totalPages && (
                <ListingLink href={pageHref(result.page + 1)} className="btn-secondary min-h-11">
                  Nästa
                </ListingLink>
              )}
            </nav>
          )}
        </ListingResults>
      </ListingNavigation>
    </div>
  );
}
