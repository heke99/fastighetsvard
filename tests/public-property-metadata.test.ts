import { afterEach, expect, it, vi } from "vitest";
import { generateMetadata } from "@/app/(public)/vara-fastigheter/[id]/page";
import { getAppUrl, getPublicCanonicalOrigin } from "@/lib/app-url";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";

vi.mock("@/lib/repositories/public-catalog", () => ({
  getPublicProperty: async (id: string) => id === "hidden" ? null : {
    name: id === "a" ? "Eken" : "Linden", address: "Testgatan", city: "Motala",
  },
  listPublicSitemapPaths: async () => ["/vara-fastigheter/a"],
}));

afterEach(() => vi.unstubAllEnvs());

it("sets distinct metadata for public properties and suppresses indexing when absent", async () => {
  const metadata = (id: string) => generateMetadata({ params: Promise.resolve({ id }) });
  expect(await metadata("a")).toMatchObject({ title: "Eken – Motala", alternates: { canonical: "/vara-fastigheter/a" } });
  expect(await metadata("b")).toMatchObject({ title: "Linden – Motala", alternates: { canonical: "/vara-fastigheter/b" } });
  expect(await metadata("hidden")).toEqual({ robots: { index: false } });
});

it("links public search metadata straight to the final production origin", async () => {
  vi.stubEnv("APP_URL", '"https://faddebo.se"');
  const { metadata } = await import("@/app/layout");
  const property = await generateMetadata({ params: Promise.resolve({ id: "a" }) });
  const propertyUrl = new URL(property.alternates!.canonical!, metadata.metadataBase!);

  expect(propertyUrl.href).toBe("https://www.faddebo.se/vara-fastigheter/a");
  expect(await sitemap()).toContainEqual({ url: propertyUrl.href });
  expect(robots().sitemap).toBe("https://www.faddebo.se/sitemap.xml");
  expect(getAppUrl()).toBe("https://faddebo.se");
});

it.each(["http://127.0.0.1:3389", "https://preview.example.invalid"])(
  "keeps public metadata on %s for other environments",
  async (origin) => {
    vi.stubEnv("APP_URL", origin);
    expect(getPublicCanonicalOrigin()).toBe(origin);
    expect(robots().sitemap).toBe(`${origin}/sitemap.xml`);
    expect(await sitemap()).toContainEqual({ url: `${origin}/vara-fastigheter/a` });
  }
);
