import type { MetadataRoute } from "next";
import { getBranding } from "@/lib/branding";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin/", "/mina-sidor/", "/api/", "/auth/"],
    },
    sitemap: new URL("/sitemap.xml", getBranding().appUrl).href,
  };
}
