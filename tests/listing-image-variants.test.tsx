import React from "react";
import sharp from "sharp";
import { renderToStaticMarkup } from "react-dom/server";
import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { LISTING_IMAGE_WIDTHS, listingMediaOfKind, privateListingImageSources } from "@/lib/listing-image";
import { listingImageVariant, readListingImageBytes } from "@/lib/listing-image-variants";
import { LISTING_MEDIA_MAX_BYTES } from "@/lib/listing-upload";
import { ListingPhoto } from "@/components/ListingPhoto";

let original: Buffer;
beforeAll(async () => {
  const pixels = Buffer.alloc(1800 * 1200 * 3);
  let seed = 42;
  for (let i = 0; i < pixels.length; i += 1) { seed = (seed * 1664525 + 1013904223) >>> 0; pixels[i] = seed >>> 24; }
  original = await sharp(pixels, { raw: { width: 1800, height: 1200, channels: 3 } }).png().toBuffer();
});
afterEach(() => vi.unstubAllGlobals());

describe("authorized responsive listing images", () => {
  it("offers explicit mobile/desktop variants through the same authorized path", () => {
    vi.stubGlobal("React", React);
    const sources = privateListingImageSources("/api/media/annons/photo-1")!;
    expect(sources.src).toBe("/api/media/annons/photo-1?w=960");
    for (const width of LISTING_IMAGE_WIDTHS) expect(sources.srcSet).toContain(`?w=${width} ${width}w`);
    const html = renderToStaticMarkup(<ListingPhoto src="/api/media/annons/photo-1" alt="Objektet" sizes="100vw" className="object-cover" />);
    expect(html).toContain('sizes="100vw"');
    expect(html).toContain("srcSet=");
    expect(html).not.toContain("/_next/image");
    expect(html).not.toContain("storage/v1");
  });
  it.each(["https://example.test/photo.jpg", "//example.test/api/media/annons/id", "/api/media/annons/id?token=private", "/api/media/annons/../private"])('does not rewrite unrelated or ambiguous source "%s"', src => {
    expect(privateListingImageSources(src)).toBeNull();
  });
  it("produces the requested aspect-preserving mobile size and strips original metadata", async () => {
    const bytes = await listingImageVariant(randomUUID(), 480, async () => original);
    expect(await sharp(bytes).metadata()).toMatchObject({ format: "webp", width: 480, height: 320 });
    expect((await sharp(bytes).metadata()).exif).toBeUndefined();
    expect(bytes.length).toBeLessThan(original.length / 5);
  });
  it("coalesces concurrent variants and reuses bytes without another Storage read", async () => {
    const key = randomUUID();
    const load = vi.fn(async () => original);
    const results = await Promise.all(Array.from({ length: 20 }, () => listingImageVariant(key, 640, load)));
    expect(load).toHaveBeenCalledTimes(1);
    expect(results.every(bytes => bytes.equals(results[0]))).toBe(true);
    await listingImageVariant(key, 640, load);
    expect(load).toHaveBeenCalledTimes(1);
  });
  it("does not enlarge small images", async () => {
    const small = await sharp({ create: { width: 60, height: 40, channels: 3, background: "red" } }).png().toBuffer();
    const resized = await listingImageVariant(randomUUID(), 1920, async () => small);
    expect(await sharp(resized).metadata()).toMatchObject({ width: 60, height: 40 });
  });
  it("does not retain failed transformations and permits recovery", async () => {
    const key = randomUUID();
    await expect(listingImageVariant(key, 320, async () => Buffer.from("invalid"))).rejects.toThrow();
    expect((await listingImageVariant(key, 320, async () => original)).length).toBeGreaterThan(0);
  });
  it("rejects oversized streamed bytes even without a Content-Length header", async () => {
    const response = new Response(new Uint8Array(LISTING_MEDIA_MAX_BYTES + 1));
    await expect(readListingImageBytes(response)).rejects.toThrow("size limit");
    await expect(readListingImageBytes(new Response(null))).rejects.toThrow();
  });
});

it("FAD-006/115: all catalog views select the same first usable photo; floor plans stay separate",()=>{
 const media=[{id:"plan",kind:"FLOORPLAN",url:"/plan"},{id:"empty",kind:"IMAGE",url:" "},{id:"first",kind:"IMAGE",url:"/first"},{id:"second",kind:"IMAGE",url:"/second"}];
 expect(listingMediaOfKind(media,"IMAGE").map(item=>item.id)).toEqual(["first","second"]);
 expect(listingMediaOfKind(media,"FLOORPLAN").map(item=>item.id)).toEqual(["plan"]);
 expect(listingMediaOfKind(undefined,"IMAGE")).toEqual([]);
});
it("FAD-115: private list images are lazy while the detail cover is prioritized",()=>{
 vi.stubGlobal("React",React);
 const props={src:"/api/media/annons/photo-1",alt:"Objektet",sizes:"100vw",className:"object-cover"};
 expect(renderToStaticMarkup(<ListingPhoto {...props}/>)).toContain('loading="lazy"');
 const hero=renderToStaticMarkup(<ListingPhoto {...props} priority/>);
 expect(hero).toContain('loading="eager"'); expect(hero).toContain('fetchPriority="high"');
});
