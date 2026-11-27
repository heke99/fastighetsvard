import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ListingSearchPage } from "@/components/ListingSearch";
import { isOptimizableListingImage, listingImageRemotePattern } from "@/lib/listing-image";

const { searchListings } = vi.hoisted(() => ({
  searchListings: vi.fn().mockResolvedValue({ items: [], total: 144, page: 6, totalPages: 12 }),
}));

vi.mock("@/lib/services/listings", () => ({ searchListings }));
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

  it("explains an impossible date without sending it to the catalog", async () => {
    const html = await renderSearch({ moveIn: "2026-02-30" });
    expect(html).toContain("Datumet i söklänken är ogiltigt");
    expect(searchListings.mock.calls[0][0].moveInBefore).toBeUndefined();
  });

  it("includes the whole selected date in the catalog cutoff", async () => {
    await renderSearch({ moveIn: "2028-02-29" });
    expect(searchListings.mock.calls[0][0].moveInBefore.toISOString())
      .toBe("2028-02-29T23:59:59.999Z");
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
