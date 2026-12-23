import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: vi.fn(), search: vi.fn(), cities: vi.fn(), favorites: vi.fn(), saved: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/lib/services/listings", () => ({ searchListings: mocks.search }));
vi.mock("@/lib/repositories/public-catalog", () => ({ listPublishedCities: mocks.cities, listFavoriteListingIds: mocks.favorites }));
vi.mock("@/lib/repositories/portal-records", () => ({ hasMySavedSearch: mocks.saved }));
vi.mock("@/components/ListingCard", () => ({ ListingCard: ({ listing }: { listing: { title: string } }) => <article>{listing.title}</article> }));
vi.mock("@/components/SaveSearchButton", () => ({ SaveSearchButton: () => <button>Spara sökning</button> }));
vi.mock("@/components/ListingPhoto", () => ({ ListingPhoto: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} /> }));
import { ListingSearchPage } from "@/components/ListingSearch";
import { ListingMediaGallery } from "@/components/ListingMediaGallery";

beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal("React", React);
  mocks.user.mockResolvedValue(null);
  mocks.cities.mockResolvedValue(["Linköping"]);
  mocks.favorites.mockResolvedValue(new Set());
  mocks.saved.mockResolvedValue(false);
  mocks.search.mockResolvedValue({ items: [], total: 0, page: 1, perPage: 12, totalPages: 0 });
});
afterEach(() => vi.unstubAllGlobals());
const defaults = { title: "Lediga bostäder", description: "Sök bland publicerade objekt", basePath: "/lediga-bostader", category: "RENTAL" as const };

describe("public search recovery and filters", () => {
  it("removes one filter while preserving other normalized filters and the selected sort", async () => {
    const html = renderToStaticMarkup(await ListingSearchPage({ ...defaults, searchParams: { q: "centrum", balcony: "1", sort: "rent_asc", page: "3" } }));
    expect(html).toContain('aria-label="Ta bort filter: Balkong"');
    expect(html).toContain('href="/lediga-bostader?q=centrum&amp;sort=rent_asc"');
    expect(html).toContain('<details open=""');
    expect(html).not.toContain('href="/lediga-bostader?q=centrum&amp;sort=rent_asc&amp;page=3"');
    expect(mocks.search).toHaveBeenCalledWith(expect.objectContaining({ q: "centrum", balcony: true, sort: "rent_asc", page: 3 }));
  });
  it("offers filter reset for a filtered empty result and distinguishes an empty catalog", async () => {
    const filtered = renderToStaticMarkup(await ListingSearchPage({ ...defaults, searchParams: { q: "unknown" } }));
    expect(filtered).toContain("Inga objekt matchade din sökning");
    expect(filtered).toContain("Rensa alla filter");
    const empty = renderToStaticMarkup(await ListingSearchPage({ ...defaults, searchParams: {} }));
    expect(empty).toContain("Inga lediga objekt just nu");
    expect(empty).not.toContain("Inga objekt matchade din sökning");
  });
  it("returns an out-of-range page to the first result page without clearing its search", async () => {
    mocks.search.mockResolvedValue({ items: [], total: 24, page: 7, perPage: 12, totalPages: 2 });
    const html = renderToStaticMarkup(await ListingSearchPage({ ...defaults, searchParams: { q: "centrum", page: "7" } }));
    expect(html).toContain("Den här resultatsidan finns inte");
    expect(html).toContain('href="/lediga-bostader?q=centrum&amp;page=1"');
    expect(html).toContain("Till första resultatsidan");
    expect(html).not.toContain("Inga objekt matchade din sökning");
  });
  it("never offers a parking area filter the canonical search ignores and normalizes invalid page input", async () => {
    const html = renderToStaticMarkup(await ListingSearchPage({ ...defaults, category: "PARKING", basePath: "/parkering", searchParams: { areaMin: "50", rooms: "3", page: "2junk" } }));
    expect(html).not.toContain('name="areaMin"');
    expect(html).not.toContain('name="rooms"');
    expect(mocks.search).toHaveBeenCalledWith(expect.objectContaining({ livingAreaMin: undefined, roomsMin: undefined, page: 1 }));
  });
  it("makes the canonical floor filter editable and explains reversed amount ranges", async () => {
    const html = renderToStaticMarkup(await ListingSearchPage({ ...defaults, searchParams: { floorMin: "2", rentMin: "10000", rentMax: "5000" } }));
    expect(html).toContain('name="floorMin"');
    expect(html).toContain("Det lägsta beloppet är högre än det högsta");
    expect(mocks.search).toHaveBeenCalledWith(expect.objectContaining({ floorMin: 2, rentMin: 10000, rentMax: 5000 }));
  });
});

describe("public image and floorplan access", () => {
  it("renders named keyboard-operable image controls and a labelled native dialog", () => {
    const html = renderToStaticMarkup(<ListingMediaGallery images={[{ id: "first", url: "https://assets.example.test/plan.png", caption: "Entréplan" }]} title="Planritning" />);
    expect(html).toContain('type="button" aria-label="Förstora Entréplan"');
    expect(html).toContain("<dialog");
    expect(html).toContain("aria-labelledby=");
    expect(html).toContain(">Stäng</button>");
  });
});

it("FAD-164: mixed featured catalog passes the same filter to the search, removal and page links", async () => {
  mocks.search.mockResolvedValue({items:[],total:24,page:1,perPage:12,totalPages:2});
  const html=renderToStaticMarkup(await ListingSearchPage({...defaults,category:undefined,basePath:"/lediga-objekt",searchParams:{featured:"1",sort:"rent_asc"}}));
  expect(mocks.search).toHaveBeenCalledWith(expect.objectContaining({categories:["RENTAL","COMMERCIAL"],featured:true,sort:"rent_asc"}));
  expect(html).toContain('name="featured"');
  expect(html).toContain("Ta bort filter: Endast utvalda objekt");
  expect(html).toContain("featured=1&amp;sort=rent_asc&amp;page=2");
});

it("FAD-026: guest can save a filtered search after login whether results exist or not",async()=>{for(const total of [0,1]){mocks.search.mockResolvedValue({items:total?[{id:"listing",title:"Test"}]:[],total,page:1,perPage:12,totalPages:total});const html=renderToStaticMarkup(await ListingSearchPage({...defaults,searchParams:{q:"centrum",balcony:"1"}}));expect(html).toContain("Logga in för att spara sökningen");expect(html).toContain("next=%2Flediga-bostader%3Fq%3Dcentrum%26balcony%3D1");expect(html.match(/Logga in för att spara sökningen/g)).toHaveLength(1);}});
it("FAD-037: commercial search omits residential flags and uses commercial area labels",async()=>{const html=renderToStaticMarkup(await ListingSearchPage({...defaults,category:"COMMERCIAL",basePath:"/lokaler",searchParams:{student:"1",senior:"1",rooms:"3"}}));for(const key of ["student","senior","rooms","balcony"])expect(html).not.toContain('name="'+key+'"');expect(html).toContain("Minsta lokalarea");expect(html).toContain("Lokalarea, störst först");});

it("starts public reads without waiting for identity and limits personal reads to the authenticated user", async () => {
  let resolveUser!: (value: unknown) => void;
  mocks.user.mockReturnValueOnce(new Promise(resolve => { resolveUser = resolve; }));
  const page = ListingSearchPage({ ...defaults, searchParams: { q: "Vadstena", page: "3" } });
  expect(mocks.search).toHaveBeenCalledOnce();
  expect(mocks.cities).toHaveBeenCalledOnce();
  expect(mocks.favorites).not.toHaveBeenCalled();
  expect(mocks.saved).not.toHaveBeenCalled();
  resolveUser({ personId: "person", organizationId: "org" });
  const html = renderToStaticMarkup(await page);
  expect(mocks.favorites).toHaveBeenCalledWith("person");
  expect(mocks.saved).toHaveBeenCalledWith("org", "person", { basePath: defaults.basePath, q: "Vadstena" });
  expect(html).toMatch(/id="listing-results"[^>]+aria-busy="false"/);
  expect(html).toMatch(/id="listing-filters"[^>]+action="\/lediga-bostader"[^>]+method="get"/);
  expect(html).toContain('href="/lediga-bostader"');
});
