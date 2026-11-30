"use client";

import { useEffect, useState } from "react";
import photos from "@/lib/home-photos.json";

export function HomeHeroSlideshow() {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(true);
  const [visible, setVisible] = useState(true);
  const [failed, setFailed] = useState<number[]>([]);
  const [loaded, setLoaded] = useState<number[]>([]);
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
  const current = available.includes(active) ? active : available.find(index => loaded.includes(index)) ?? available[0];
  useEffect(() => {
    if (paused || reduced || !visible || loaded.filter(index => !failed.includes(index)).length < 2) return;
    const timer = window.setInterval(() => setActive(index => {
      const next = photos.map((_, i) => i).filter(i => loaded.includes(i) && !failed.includes(i));
      return next[(next.indexOf(index) + 1) % next.length] ?? 0;
    }), 6500);
    return () => window.clearInterval(timer);
  }, [paused, reduced, visible, failed, loaded]);
  const photo = current === undefined ? undefined : photos[current];
  const navigate = (step:number) => {
    const next = available.filter(index => loaded.includes(index));
    if (!next.length) return;
    setPaused(true);
    setActive(next[(next.indexOf(current ?? 0)+step+next.length)%next.length]);
  };
  return <>
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden bg-brand-950">
      {photos.map((item, index) => failed.includes(index) ? null : (
        <picture key={item.key} className={"absolute inset-0 motion-safe:transition-opacity motion-safe:duration-[1200ms] " + (index === current ? "opacity-100" : "opacity-0")}>
          <source media="(max-width: 767px)" srcSet={"/hero/"+item.key+"-800.webp"} />
          <img src={"/hero/"+item.key+"-1600.webp"} alt="" decoding="async" loading={index===0?"eager":"lazy"} fetchPriority={index===0?"high":"low"}
            onLoad={() => setLoaded(previous => previous.includes(index)?previous:[...previous,index])}
            onError={() => setFailed(previous => previous.includes(index)?previous:[...previous,index])}
            className="h-full w-full object-cover" />
        </picture>
      ))}
      <div className="absolute inset-0 bg-gradient-to-r from-stone-950/85 via-stone-950/65 to-stone-950/30" />
    </div>
    <div className="absolute bottom-3 left-4 right-4 z-10 flex flex-wrap items-center justify-between gap-2 text-xs text-white sm:left-6 sm:right-6">
      {photo && <span className="rounded bg-stone-950/85 px-2 py-1">{photo.name} · Foto: <a className="underline" href={"https://commons.wikimedia.org/wiki/File:" + encodeURIComponent(photo.file)}>{photo.author}</a> · <a className="underline" href={"https://creativecommons.org/licenses/" + photo.licensePath + "/"}>{photo.license}</a> · <a className="underline" href={"/hero/"+photo.key+"-1600.webp"}>Bearbetad bild</a> · beskärning och WebP</span>}
      {available.length>1 && <div className="flex flex-wrap gap-2">
        <button type="button" aria-label="Föregående bild" disabled={loaded.length<2} className="min-h-11 rounded-full border border-white/70 bg-stone-950/80 px-3" onClick={()=>navigate(-1)}>‹</button>
        {!reduced && <button type="button" className="min-h-11 rounded-full border border-white/70 bg-stone-950/80 px-4 font-medium" onClick={() => setPaused(value => !value)}>{paused ? "Spela bildspel" : "Pausa bildspel"}</button>}
        <button type="button" aria-label="Nästa bild" disabled={loaded.length<2} className="min-h-11 rounded-full border border-white/70 bg-stone-950/80 px-3" onClick={()=>navigate(1)}>›</button>
      </div>}
    </div>
  </>;
}
