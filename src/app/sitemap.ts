import type { MetadataRoute } from "next";
import { getPublicCanonicalOrigin } from "@/lib/app-url";
import { listPublicSitemapPaths } from "@/lib/repositories/public-catalog";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = getPublicCanonicalOrigin();
  const paths = ["/", "/lediga-bostader", "/lediga-objekt", "/lokaler", "/vara-fastigheter", "/kontakt",
    "/boenderegler", "/intresseanmalan", "/felanmalan", "/vanliga-fragor", "/integritetspolicy", "/tillganglighet", "/bildkallor"];
  paths.push(...await listPublicSitemapPaths());
  return Array.from(new Set(paths), (path) => ({ url: new URL(path, origin).href }));
}
