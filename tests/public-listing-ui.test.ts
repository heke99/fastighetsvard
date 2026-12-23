import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ListingSearchPage } from "@/components/ListingSearch";
import { formatSek } from "@/components/ListingCard";
import { isOptimizableListingImage, listingImageRemotePattern } from "@/lib/listing-image";

const { searchListings } = vi.hoisted(() => ({
  searchListings: vi.fn().mockResolvedValue({ items: [], total: 144, page: 6, totalPages: 12 }),
}));

vi.mock("@/lib/services/listings", () => ({ searchListings }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => null }));
vi.mock("@/lib/repositories/public-catalog", () => ({
  listPublishedCities: async () => ["Vadstena"],
  listFavoriteListingIds: async () => new Set<string>(),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  searchListings.mockClear();
});

describe("public listing search", () => {
  async function renderSearch(searchParams: Record<string, string>, category: "RENTAL" | "COMMERCIAL" | "SALE" | "PARKING" = "RENTAL") {
    vi.stubGlobal("React", React);
    return renderToStaticMarkup(await ListingSearchPage({
      title: "Lediga bostäder",
      description: "Hitta en bostad",
      basePath: { RENTAL: "/lediga-bostader", COMMERCIAL: "/lokaler", SALE: "/till-salu", PARKING: "/parkering" }[category],
      category,
      searchParams,
    }));
  }

  it("preserves sorting and filters in paginated results and renders a bounded page window", async () => {
    const html = await renderSearch({ city: "Vadstena", page: "6", sort: "rent_asc" });
    expect(html).toContain('type="hidden" name="sort" value="rent_asc"');
    expect(html).toContain("city=Vadstena&amp;sort=rent_asc&amp;page=5");
    expect(html).toContain("Föregående");
    expect(html).toContain("Nästa");
    expect(html).toContain('aria-label="Sida 6" aria-current="page"');
    expect([...html.matchAll(/aria-label="Sida (\d+)"/g)].map((match) => match[1]))
      .toEqual(["1", "5", "6", "7", "12"]);
  });

  it("shows active floor, elevator and selected city and preserves them across pages", async () => {
    const html = await renderSearch({ city: "Motala", floorMin: "2", elevator: "1", rentMax: "9000" });
    expect(html).toContain('<details open=');
    expect(html).toContain('name="floorMin"');
    expect(html).toContain('<option value="Motala" selected="">Motala</option>');
    expect(html).toContain('city=Motala&amp;rentMax=9000&amp;floorMin=2&amp;elevator=1&amp;page=5');
    expect(searchListings.mock.calls[0][0]).toMatchObject({ city: "Motala", floorMin: 2, elevator: true, rentMax: 9000 });
  });

  it("keeps both home-page categories in the mixed catalog", async () => {
    vi.stubGlobal("React", React);
    const html = renderToStaticMarkup(await ListingSearchPage({
      title: "Lediga bostäder och lokaler",
      description: "Publicerade objekt",
      basePath: "/lediga-objekt",
      searchParams: { floorMin: "2", elevator: "1", page: "6" },
    }));
    expect(searchListings.mock.calls[0][0]).toMatchObject({
      categories: ["RENTAL", "COMMERCIAL"], elevator: true, floorMin: undefined,
    });
    expect(html).toContain("/lediga-objekt?elevator=1&amp;page=5");
    expect(html).not.toContain('name="floorMin"');
  });

  it("offers a return that preserves filters when the result page is out of range", async () => {
    searchListings.mockResolvedValueOnce({ items: [], total: 13, page: 1000, totalPages: 2 });
    const html = await renderSearch({ city: "Vadstena", page: "1000" });
    expect(html).toContain("Den här resultatsidan finns inte längre");
    expect(html).toContain('href="/lediga-bostader?city=Vadstena"');
  });

  it("explains an impossible date without sending it to the catalog", async () => {
    const html = await renderSearch({ moveIn: "2026-02-30" });
    expect(html).toContain("Datumet i söklänken är inte giltigt");
    expect(searchListings.mock.calls[0][0].moveInBefore).toBeUndefined();
  });

  it("includes the whole selected date in the catalog cutoff", async () => {
    await renderSearch({ moveIn: "2028-02-29" });
    expect(searchListings.mock.calls[0][0].moveInBefore.toISOString())
      .toBe("2028-02-29T23:59:59.999Z");
  });

  it("displays öre and lets renters filter by the exact advertised rent", async () => {
    expect(formatSek("5200.49").replace(/\s/g, " ")).toBe("5 200,49");
    expect(formatSek("5200.50").replace(/\s/g, " ")).toBe("5 200,50");
    expect(formatSek("5200.00").replace(/\s/g, " ")).toBe("5 200");
    const html = await renderSearch({ rentMin: "4999.50", rentMax: "5200.49" });
    expect(html).toMatch(/<input[^>]*id="rentMin"[^>]*step="0\.01"/);
    expect(html).toMatch(/<input[^>]*id="rentMax"[^>]*step="0\.01"/);
    expect(searchListings.mock.calls[0][0]).toMatchObject({ rentMin: 4999.5, rentMax: 5200.49 });
  });

  it("uses compact commercial filters and sends a guest back to the selected search", async () => {
    searchListings.mockResolvedValueOnce({ items: [], total: 0, page: 1, totalPages: 0 });
    const html = await renderSearch({ city: "Vadstena", rooms: "3", pets: "1", page: "2" }, "COMMERCIAL");
    expect(html).toContain("<details ");
    expect(html).toContain("Minsta lokalarea");
    expect(html).not.toContain("Studentbostad");
    expect(html).not.toContain("Minst antal rum");
    expect(html).not.toContain("Husdjur tillåtna");
    expect(html.match(/Inga objekt matchade din sökning/g)).toHaveLength(1);
    expect(html).toContain("/logga-in?next=%2Flokaler%3Fcity%3DVadstena");
    expect(searchListings.mock.calls[0][0]).toMatchObject({ roomsMin: undefined, pets: undefined });
  });
  it.each([
    ["SALE", "/till-salu", "Pris från"],
    ["PARKING", "/parkering", "Hyra från"],
  ] as const)("keeps %s searches in their own category across result pages", async (category, path, filterLabel) => {
    const html = await renderSearch({ city: "Vadstena", page: "6" }, category);
    expect(html).toContain(`${path}?city=Vadstena&amp;page=5`);
    expect(html).toContain(filterLabel);
    expect(searchListings.mock.calls[0][0]).toMatchObject({ category, city: "Vadstena" });
  });

});

describe("listing image optimization", () => {
  it("ties image optimization to the configured storage host and public listing bucket", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", '"https://faddebo-test.example"');
    expect(listingImageRemotePattern()).toMatchObject({
      hostname: "faddebo-test.example",
      pathname: "/storage/v1/object/public/listing-media/**",
      search: "",
    });
    expect(isOptimizableListingImage("https://faddebo-test.example/storage/v1/object/public/listing-media/photo.png"))
      .toBe(true);
    expect(isOptimizableListingImage("https://other.example/storage/v1/object/public/listing-media/photo.png"))
      .toBe(false);
    expect(isOptimizableListingImage("https://faddebo-test.example/storage/v1/object/public/private-files/photo.png"))
      .toBe(false);
  });
});
