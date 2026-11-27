import type { MetadataRoute } from "next";
import { getBranding } from "@/lib/branding";
import { searchPublicListings } from "@/lib/repositories/public-catalog";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { appUrl } = getBranding();
  const paths = ["/", "/lediga-bostader", "/lokaler", "/till-salu", "/parkering", "/vara-fastigheter", "/kontakt",
    "/vanliga-fragor", "/integritetspolicy", "/tillganglighet"];
  const perPage = 48;
  let page = 1;
  let totalPages: number;
  do {
    const listings = await searchPublicListings({ page, perPage });
    paths.push(...listings.items.map(({ slug }) => `/annons/${encodeURIComponent(String(slug))}`));
    totalPages = listings.totalPages;
    page += 1;
  } while (page <= totalPages);

  return Array.from(new Set(paths), (path) => ({ url: new URL(path, appUrl).href }));
}
