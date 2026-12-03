export const LISTING_STAGE_BUCKET = "listing-media-staging";
export const LISTING_MEDIA_MAX_FILES = 12;
export const LISTING_MEDIA_MAX_BYTES = 15 * 1024 * 1024;
export const LISTING_MEDIA_MAX_PIXELS = 40_000_000;
export const LISTING_MEDIA_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;
export type ListingMediaKind = "IMAGE" | "FLOORPLAN";

export const LISTING_MEDIA_CAPTION_MAX = 120;
