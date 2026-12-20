import "server-only";
import sharp from "sharp";
import { LISTING_IMAGE_WIDTHS } from "@/lib/listing-image";
import { LISTING_MEDIA_MAX_BYTES, LISTING_MEDIA_MAX_PIXELS } from "@/lib/listing-upload";

const CACHE_MAX_BYTES = 32 * 1024 * 1024;
const CACHE_MAX_ENTRIES = 128;
const CACHE_TTL_MS = 5 * 60_000;
const variants = new Map<string, { bytes: Buffer; expiresAt: number }>();
const pending = new Map<string, Promise<Buffer>>();
const waiting: (() => void)[] = [];
let cachedBytes = 0;
let running = 0;

export class ListingImageBusyError extends Error {}

async function transformSlot<T>(work: () => Promise<T>): Promise<T> {
  if (running >= 4) {
    if (waiting.length >= 32) throw new ListingImageBusyError("Image processing capacity reached");
    await new Promise<void>(resolve => waiting.push(resolve));
  } else running += 1;
  try { return await work(); }
  finally {
    const next = waiting.shift();
    if (next) next(); else running -= 1;
  }
}

export async function readListingImageBytes(response: Response): Promise<Buffer> {
  const size = Number(response.headers.get("content-length"));
  if (!response.body || size > LISTING_MEDIA_MAX_BYTES) throw new Error("Image exceeds size limit");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > LISTING_MEDIA_MAX_BYTES) throw new Error("Image exceeds size limit");
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally { reader.releaseLock(); }
  if (!received) throw new Error("Empty image");
  return Buffer.concat(chunks, received);
}

/** Render at source dimensions after authorization. Sharp strips metadata by default. */
export async function publishedPhoto(source: Buffer, type: string) {
  if (!source.length || source.length > LISTING_MEDIA_MAX_BYTES) throw new Error("Invalid image size");
  return transformSlot(async () => {
    const image = sharp(source, { failOn: "warning", limitInputPixels: LISTING_MEDIA_MAX_PIXELS, pages: 1 });
    const { format } = await image.metadata();
    const expected = type === "image/avif" ? "heif" : type.slice(6);
    if (!format || format !== expected || !["jpeg", "png", "webp", "heif"].includes(format)) throw new Error("Invalid image type");
    image.rotate().timeout({ seconds: 8 });
    if (format === "heif") image.avif({ quality: 85, effort: 3 });
    if (format === "jpeg") image.jpeg({ quality: 92 });
    if (format === "webp") image.webp({ quality: 92 });
    return new Uint8Array(await image.toBuffer());
  });
}

async function renderListingImage(source: Buffer, width: number): Promise<Buffer> {
  const image = sharp(source, { failOn: "warning", limitInputPixels: LISTING_MEDIA_MAX_PIXELS, pages: 1 });
  const metadata = await image.metadata();
  if (!metadata.width || !metadata.height || !["jpeg", "png", "webp", "avif", "heif"].includes(metadata.format ?? "")) {
    throw new Error("Unsupported image");
  }
  return image.rotate().resize({ width, withoutEnlargement: true })
    .webp({ quality: 80, effort: 3 }).timeout({ seconds: 5 }).toBuffer();
}

/** Verify the image can actually render before making its original bytes durable. */
export async function validateListingImage(source: Buffer): Promise<boolean> {
  return transformSlot(async () => {
    try {
      await renderListingImage(source, Math.max(...LISTING_IMAGE_WIDTHS));
      return true;
    } catch {
      return false;
    }
  });
}

/** Call only after a fresh publication/property-scope check. Never HTTP-cache its output. */
export async function listingImageVariant(storageKey: string, width: number, load: () => Promise<Buffer>): Promise<Buffer> {
  const key = `${storageKey}:${width}:webp-v1`;
  const existing = variants.get(key);
  if (existing) {
    variants.delete(key);
    if (existing.expiresAt > Date.now()) {
      variants.set(key, existing);
      return existing.bytes;
    }
    cachedBytes -= existing.bytes.length;
  }
  const active = pending.get(key);
  if (active) return active;
  const processing = transformSlot(async () => {
    const bytes = await renderListingImage(await load(), width);
    while (variants.size && (cachedBytes + bytes.length > CACHE_MAX_BYTES || variants.size >= CACHE_MAX_ENTRIES)) {
      const oldestKey = variants.keys().next().value!;
      cachedBytes -= variants.get(oldestKey)!.bytes.length;
      variants.delete(oldestKey);
    }
    if (bytes.length <= CACHE_MAX_BYTES) {
      variants.set(key, { bytes, expiresAt: Date.now() + CACHE_TTL_MS });
      cachedBytes += bytes.length;
    }
    return bytes;
  });
  pending.set(key, processing);
  try { return await processing; }
  finally { pending.delete(key); }
}
