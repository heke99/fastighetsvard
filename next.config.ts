import type { NextConfig } from "next";
import { createHash } from "node:crypto";
import reactPingPatch from "./scripts/next-react-ping-manifest.json";
import { listingImageRemotePattern } from "./src/lib/listing-image";
import { cleanEnvValue } from "./src/lib/env-value";

const isProduction = process.env.NODE_ENV === "production";
// Production-mode acceptance must exercise the real CSP against local Auth and
// Storage. Only an entirely loopback, non-hosted runtime may add HTTP origins.
function localSupabaseOrigin() {
  if (process.env.VERCEL || process.env.VERCEL_ENV) return undefined;
  try {
    const app = new URL(cleanEnvValue(process.env.APP_URL) || "");
    const api = new URL(cleanEnvValue(process.env.NEXT_PUBLIC_SUPABASE_URL) || "");
    const loopback = (url: URL) => url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) && !url.username && !url.password;
    return loopback(app) && loopback(api) ? api.origin : undefined;
  } catch { return undefined; }
}
const localOrigin = localSupabaseOrigin();
const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  `img-src 'self' data: blob: https:${localOrigin ? ` ${localOrigin}` : ""}`,
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  `script-src 'self' 'unsafe-inline'${isProduction ? "" : " 'unsafe-eval'"}`,
  `connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.resend.com${localOrigin ? ` ${localOrigin} ${localOrigin.replace(/^http:/, "ws:")}` : ""}`,
  "media-src 'self' blob: https:",
  "worker-src 'self' blob:",
  isProduction && !localOrigin ? "upgrade-insecure-requests" : "",
].filter(Boolean).join("; ");

const listingImagePattern = listingImageRemotePattern();
// Webpack treats node_modules as immutable. Its restored cache otherwise can
// emit the pre-patch renderer even after postinstall verifies the actual files.
const reactPingCacheVersion = `|faddebo-react-ping-${createHash("sha256").update(JSON.stringify(reactPingPatch)).digest("hex")}`;
const nextConfig: NextConfig = {
  // The isolated PDF parser executes as a child process in the signing routes.
  outputFileTracingIncludes: {
    "/admin/avtal/*/signering": ["./scripts/validate-signing-pdf.mjs", "./node_modules/pdfjs-dist/legacy/build/pdf.mjs", "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs", "./node_modules/pdfjs-dist/package.json"],
  },
  experimental: { cpus: 2, serverActions: { bodySizeLimit: "5mb" } },
  images: { remotePatterns: listingImagePattern ? [listingImagePattern] : [] },
  poweredByHeader: false,
  webpack(config) {
    if (config.cache && typeof config.cache === "object" && config.cache.type === "filesystem") {
      const previous = config.cache.version ?? "";
      if (!previous.endsWith(reactPingCacheVersion)) config.cache.version = previous + reactPingCacheVersion;
    }
    return config;
  },
  async redirects() {
    return [
      { source: "/aterstall-losenord/:token", destination: "/glomt-losenord?utgangen=1", permanent: false },
    ];
  },
  async headers() {
    const securityHeaders = [
      { key: "Content-Security-Policy", value: contentSecurityPolicy },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
    ];
    if (isProduction && !localOrigin) {
      securityHeaders.push({ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" });
    }
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
