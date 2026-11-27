import { cleanEnvValue } from "./env-value";

const listingMediaPath = "/storage/v1/object/public/listing-media/";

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
