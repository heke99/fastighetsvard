import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ListingPage from "@/app/(public)/annons/[slug]/page";
import ApplyPage from "@/app/(public)/annons/[slug]/ansok/page";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  listing: vi.fn(),
  applicationId: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/components/FavoriteButton", () => ({ FavoriteButton: () => null }));
vi.mock("@/lib/repositories/public-catalog", () => ({
  getPublicListingBySlug: mocks.listing,
  getCurrentActiveApplicationId: mocks.applicationId,
  getCurrentActiveTenancy: async () => null,
  isFavoriteListing: async () => false,
}));
vi.mock("@/lib/repositories/application-prefill", () => ({
  getMyApplicationPrefill: async () => null,
}));

const params = Promise.resolve({ slug: "eken" });

beforeEach(() => {
  vi.stubGlobal("React", React);
  mocks.user.mockReset().mockResolvedValue({ personId: "person" });
  mocks.listing.mockReset().mockResolvedValue({
    id: "published-listing",
    slug: "eken",
    category: "RENTAL",
    title: "Eken",
    description: "En lägenhet i centrala Motala.",
    viewings: [],
    unit: {
      address: "Testgatan 1",
      city: "Motala",
      unitNumber: "1",
      media: [],
      property: {},
    },
  });
  mocks.applicationId.mockReset().mockResolvedValue(null);
});

afterEach(() => vi.unstubAllGlobals());

describe("application entry from the published listing", () => {
  it("links to the exact earlier application on both public entry pages", async () => {
    mocks.applicationId.mockResolvedValue("earlier-application");
    const listing = renderToStaticMarkup(await ListingPage({ params }));
    const apply = renderToStaticMarkup(await ApplyPage({ params }));

    expect(listing.match(/href="\/mina-sidor\/ansokningar\/earlier-application"/g)).toHaveLength(3);
    expect(apply).toContain('href="/mina-sidor/ansokningar/earlier-application"');
    expect(apply).toContain("Du har redan en ansökan för det här objektet.");
    expect(apply).not.toContain('name="idempotencyKey"');
    expect(mocks.applicationId).toHaveBeenNthCalledWith(1, "published-listing");
    expect(mocks.applicationId).toHaveBeenNthCalledWith(2, "published-listing");
  });

  it("renders a new form with the database income limit when there is no existing application", async () => {
    const html = renderToStaticMarkup(await ApplyPage({ params }));
    expect(html).toMatch(/<input(?=[^>]*name="monthlyIncome")(?=[^>]*max="100000000")[^>]*>/);
  });

  it("keeps the public listing available without a session and avoids any applicant lookup", async () => {
    mocks.user.mockResolvedValue(null);
    const html = renderToStaticMarkup(await ListingPage({ params }));
    expect(html).toContain("/logga-in?next=%2Fannons%2Feken%2Fansok");
    expect(mocks.applicationId).not.toHaveBeenCalled();
  });

  it("surfaces an unavailable session from the required application entry", async () => {
    const unavailable = new Error("authorizationUnavailable");
    mocks.user.mockRejectedValue(unavailable);
    await expect(ApplyPage({ params })).rejects.toBe(unavailable);
    expect(mocks.user).toHaveBeenCalledWith({ onUnavailable: "throw" });
    expect(mocks.listing).not.toHaveBeenCalled();
  });

  it("returns a signed-out applicant to the same listing's form after login", async () => {
    mocks.user.mockResolvedValue(null);
    await expect(ApplyPage({ params })).rejects.toMatchObject({
      digest: expect.stringContaining("/logga-in?next=%2Fannons%2Feken%2Fansok"),
    });
    expect(mocks.listing).not.toHaveBeenCalled();
  });
});
