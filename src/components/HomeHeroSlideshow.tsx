"use client";

import { useEffect, useState } from "react";

// Documentary photographs from Wikimedia Commons, not FaddeBo inventory photos.
// Attribution and license are exposed beside the slideshow.
const photos = [
  { name: "Vadstena vid Vättern", file: "Vadstena_vid_Vättern.jpg", hash: "9/95", author: "Jan Andersson (Janbanananas)", license: "CC BY 4.0", licensePath: "by/4.0" },
  { name: "Skenaån i Skänninge", file: "Skänninge_Sweden_park.jpg", hash: "a/a6", author: "Dvortygirl", license: "CC BY-SA 3.0", licensePath: "by-sa/3.0" },
  { name: "Järntorgsgatan i Skänninge", file: "Järntorgsgatan_i_Skänninge,_norra_delen,_juni_2005.jpg", hash: "a/a2", author: "Thuresson", license: "CC BY-SA 2.5", licensePath: "by-sa/2.5" },
  { name: "Sjön Sommen", file: "Sommen_(lake)_2.jpg", hash: "a/a3", author: "Fanny Schertzer", license: "CC BY-SA 3.0", licensePath: "by-sa/3.0" },
] as const;

function imageUrl(photo: (typeof photos)[number]) {
  const file = encodeURIComponent(photo.file);
  if (photo.file === "Järntorgsgatan_i_Skänninge,_norra_delen,_juni_2005.jpg") return "https://upload.wikimedia.org/wikipedia/commons/" + photo.hash + "/" + file;
  return "https://upload.wikimedia.org/wikipedia/commons/thumb/" + photo.hash + "/" + file + "/1280px-" + file;
}

export function HomeHeroSlideshow() {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(true);
  const [visible, setVisible] = useState(true);
  const [failed, setFailed] = useState<number[]>([]);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    const visibility = () => setVisible(!document.hidden);
    update(); visibility();
    media.addEventListener("change", update);
    document.addEventListener("visibilitychange", visibility);
    return () => { media.removeEventListener("change", update); document.removeEventListener("visibilitychange", visibility); };
  }, []);
  const available = photos.map((_, index) => index).filter(index => !failed.includes(index));
  const current = available.includes(active) ? active : available[0];
  useEffect(() => {
    if (paused || reduced || !visible || failed.length >= photos.length - 1) return;
    const timer = window.setInterval(() => setActive(index => {
      const next = photos.map((_, i) => i).filter(i => !failed.includes(i));
      return next[(next.indexOf(index) + 1) % next.length] ?? 0;
    }), 6500);
    return () => window.clearInterval(timer);
  }, [paused, reduced, visible, failed]);
  const photo = current === undefined ? undefined : photos[current];
  return <>
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden bg-brand-950">
      {photos.map((item, index) => failed.includes(index) ? null : (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={item.file} src={imageUrl(item)} alt="" referrerPolicy="no-referrer" decoding="async" loading={index === 0 ? "eager" : "lazy"}
          fetchPriority={index === 0 ? "high" : "low"}
          onError={() => setFailed(previous => previous.includes(index) ? previous : [...previous, index])}
          className={"absolute inset-0 h-full w-full object-cover motion-safe:transition-opacity motion-safe:duration-[1200ms] " + (index === current ? "opacity-100" : "opacity-0")} />
      ))}
      <div className="absolute inset-0 bg-stone-950/70" />
    </div>
    <div className="absolute bottom-3 left-4 right-4 z-10 flex flex-wrap items-center justify-between gap-2 text-xs text-white sm:left-6 sm:right-6">
      {photo && <span className="rounded bg-stone-950/85 px-2 py-1">{photo.name} · Foto: <a className="underline" href={"https://commons.wikimedia.org/wiki/File:" + encodeURIComponent(photo.file)}>{photo.author}</a> · <a className="underline" href={"https://creativecommons.org/licenses/" + photo.licensePath + "/"}>{photo.license}</a> · anpassad beskärning</span>}
      {!reduced && available.length > 1 && <button type="button" className="min-h-11 rounded-full border border-white/70 bg-stone-950/80 px-4 font-medium" onClick={() => setPaused(value => !value)}>{paused ? "Spela bildspel" : "Pausa bildspel"}</button>}
    </div>
  </>;
}
