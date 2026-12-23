/// <reference types="next/image-types/global" />
import Link from "next/link";
import photos from "@/lib/home-photos.json";

import tile0w480 from "../../public/hero/vadstena-vattern-480.webp";
import tile0w800 from "../../public/hero/vadstena-vattern-800.webp";
import tile0w1600 from "../../public/hero/vadstena-vattern-1600.webp";
import tile1w480 from "../../public/hero/skanninge-skenaan-480.webp";
import tile1w800 from "../../public/hero/skanninge-skenaan-800.webp";
import tile2w480 from "../../public/hero/skanninge-gamla-staden-480.webp";
import tile2w800 from "../../public/hero/skanninge-gamla-staden-800.webp";
import tile3w480 from "../../public/hero/sommen-480.webp";
import tile3w800 from "../../public/hero/sommen-800.webp";

// Next emits fingerprinted files under /_next/static/media for immutable caching.
const tiles = [
  { mobile: tile0w480.src, standard: tile0w800.src },
  { mobile: tile1w480.src, standard: tile1w800.src },
  { mobile: tile2w480.src, standard: tile2w800.src },
  { mobile: tile3w480.src, standard: tile3w800.src },
];

const desktopTiles = ["sm:row-span-2", "", "", "sm:col-span-2"];

export function HomeHeroPhotos() {
  return (
    <>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid grid-cols-2 grid-rows-2 overflow-hidden bg-brand-950 sm:grid-cols-[2fr_1fr_1fr]">
        {photos.map((photo, index) => (
          <picture key={photo.key} className={`min-h-0 min-w-0 ${desktopTiles[index] ?? ""}`}>
            <source media="(max-width: 639px)" srcSet={tiles[index].mobile} />
            {index === 0 && <source media="(min-width: 768px)" srcSet={tile0w1600.src} />}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={tiles[index].standard} alt="" decoding="async" fetchPriority={index === 0 ? "high" : "auto"} className="h-full w-full object-cover" />
          </picture>
        ))}
        <div className="absolute inset-0 bg-gradient-to-r from-stone-950/85 via-stone-950/65 to-stone-950/30" />
      </div>
      <Link href="/bildkallor" className="absolute bottom-3 left-4 z-10 inline-flex min-h-11 items-center rounded-full bg-stone-950/65 px-3 text-xs text-white underline decoration-white/60 underline-offset-2 hover:bg-stone-950/90 sm:left-6" aria-label="Bildkällor och fotografers licenser">
        Bildkällor
      </Link>
    </>
  );
}
