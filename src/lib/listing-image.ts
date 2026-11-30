import { cleanEnvValue } from "./env-value";

const listingMediaPath = "/storage/v1/object/public/listing-media/";
export const LISTING_IMAGE_WIDTHS = [320, 480, 640, 960, 1280, 1920] as const;

/** Variants use the same live authorization check as the original image. */
export function privateListingImageSources(src: string): { src: string; srcSet: string } | null {
  if (!/^\/api\/media\/annons\/[A-Za-z0-9_-]+$/.test(src)) return null;
  return {
    src: `${src}?w=960`,
    srcSet: LISTING_IMAGE_WIDTHS.map(width => `${src}?w=${width} ${width}w`).join(", "),
  };
}

export function getListingImageOrigin(): URL | undefined {
  const value = cleanEnvValue(process.env.NEXT_PUBLIC_SUPABASE_URL);
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url;
  } catch {
    // Let environment validation report malformed Supabase configuration.
  }
  return undefined;
}

export function isOptimizableListingImage(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.origin === getListingImageOrigin()?.origin &&
      url.pathname.startsWith(listingMediaPath) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    );
  } catch {
    return false;
  }
}

export function listingImageRemotePattern() {
  const origin = getListingImageOrigin();
  return origin
    ? { protocol: "https" as const, hostname: origin.hostname, port: origin.port, pathname: `${listingMediaPath}**`, search: "" }
    : undefined;
}

/** Keep the canonical catalog order; never use a floor plan or an empty source as a photo cover. */
type UsableListingMedia = { id: string; url: string; caption?: string | null };
export function listingMediaOfKind<T extends Record<string, unknown>>(media: readonly T[] | null | undefined, kind: "IMAGE" | "FLOORPLAN"): (T & UsableListingMedia)[] {
  return (media ?? []).filter((item): item is T & UsableListingMedia =>
    item.kind === kind && typeof item.id === "string" && item.id.trim().length > 0 &&
    typeof item.url === "string" && item.url.trim().length > 0 &&
    (item.caption == null || typeof item.caption === "string"));
}
