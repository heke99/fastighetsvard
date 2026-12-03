import type { MetadataRoute } from "next";
import { getPublicCanonicalOrigin } from "@/lib/app-url";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin/", "/mina-sidor/", "/api/", "/auth/"],
    },
    sitemap: new URL("/sitemap.xml", getPublicCanonicalOrigin()).href,
  };
}
