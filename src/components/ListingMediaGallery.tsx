"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ListingPhoto, retryListingPhoto } from "@/components/ListingPhoto";
import { privateListingImageSources } from "@/lib/listing-image";

type GalleryImage = { id: string; url: string; caption?: string | null };

export function ListingMediaGallery({ images, title, mode = "grid", startIndex = 0 }: {
  images: GalleryImage[];
  title: string;
  mode?: "cover" | "grid";
  startIndex?: number;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selection, setSelection] = useState<{ id: string; index: number } | null>(null);
  const position = selection ? images.findIndex(item => item.id === selection.id) : -1;
  const selected = selection && images.length ? (position < 0 ? Math.min(selection.index, images.length - 1) : position) : null;
  const [imageFailed, setImageFailed] = useState(false);
  const headingId = useId();
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const current = selected === null ? null : images[selected];

  useEffect(() => {
    if (!selection) return;
    if (selected === null || !current) {
      dialog.current?.close();
      setSelection(null);
    } else if (current.id !== selection.id || selected !== selection.index) {
      if (current.id !== selection.id) setImageFailed(false);
      setSelection({id: current.id, index: selected});
    }
  }, [selection, selected, current]);

  useEffect(() => {
    if (selected === null) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, [selected]);

  function open(index: number) {
    setImageFailed(false);
    setSelection({id: images[index].id, index});
    dialog.current?.showModal();
  }
  function move(direction: number) {
    setImageFailed(false);
    if (selected === null || !images.length) return;
    const next = (selected + direction + images.length) % images.length;
    setSelection({id: images[next].id, index: next});
  }

  if (!images.length) return null;
  const visibleImages = mode === "cover" ? images.slice(0, 1) : images.slice(startIndex);
  return <>
    <div className={mode === "cover" ? "h-full w-full" : "grid gap-4 sm:grid-cols-2"}>
      {visibleImages.map((photo, offset) => {
        const index = mode === "cover" ? 0 : startIndex + offset;
        const label = photo.caption?.trim() || `${title}, bild ${index + 1}`;
        return <button key={photo.id} type="button" onClick={() => open(index)} aria-label={`Förstora ${label}`} className={`group relative block w-full overflow-hidden bg-stone-100 text-left focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-brand-700 ${mode === "cover" ? "h-full" : "aspect-[4/3] rounded-lg border border-stone-200"}`}>
          <ListingPhoto src={photo.url} alt={label} sizes={mode === "cover" ? "(min-width: 1152px) 1104px, 100vw" : "(min-width: 1152px) 350px, (min-width: 640px) 48vw, 100vw"} className={mode === "cover" ? "object-cover" : "object-contain"} priority={mode === "cover"} />
          <span className="absolute bottom-3 left-3 rounded-lg bg-stone-900/85 px-3 py-2 text-sm font-semibold text-white group-hover:bg-stone-900" aria-hidden="true">{mode === "cover" && images.length > 1 ? `Visa ${images.length} bilder` : "Förstora bild"}</span>
        </button>;
      })}
    </div>
    <dialog ref={dialog} aria-labelledby={headingId} onClose={() => setSelection(null)} onKeyDown={event => {
      if (images.length < 2) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); move(event.key === "ArrowLeft" ? -1 : 1); }
    }} className="max-h-[95dvh] w-full max-w-6xl rounded-xl bg-white p-4 text-stone-900 shadow-xl backdrop:bg-stone-950/80 sm:p-6">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0"><h2 id={headingId} className="break-words font-semibold">{title}</h2><p role="status" className="mt-1 text-sm text-stone-600">{selected !== null ? `Bild ${selected + 1} av ${images.length}` : ""}{current?.caption ? ` · ${current.caption}` : ""}</p></div>
        <button type="button" autoFocus onClick={() => dialog.current?.close()} className="btn-secondary shrink-0">Stäng</button>
      </div>
      {current && <>
        {imageFailed ? <p role="alert" className="rounded-lg bg-amber-50 p-4 text-amber-900">Bilden kunde inte visas. Prova att öppna originalbilden.</p> : (
          // eslint-disable-next-line @next/next/no-img-element
          <img onTouchStart={event => { touchStart.current = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null; }} onTouchMove={event => { if (event.touches.length !== 1) touchStart.current = null; }} onTouchCancel={() => { touchStart.current = null; }} onTouchEnd={event => {
            const start = touchStart.current; touchStart.current = null;
            if (!start || images.length < 2 || event.changedTouches.length !== 1 || event.touches.length > 0) return;
            const dx = event.changedTouches[0].clientX - start.x, dy = event.changedTouches[0].clientY - start.y;
            if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) move(dx < 0 ? 1 : -1);
          }} style={{ touchAction: "pan-y pinch-zoom" }} draggable={false} key={current.id} {...(privateListingImageSources(current.url) ?? { src: current.url })} sizes="(min-width: 1152px) 1104px, 100vw" alt={current.caption?.trim() || `${title}, bild ${(selected ?? 0) + 1}`} onError={event => { if (!retryListingPhoto(event.currentTarget, current.url)) setImageFailed(true); }} className="mx-auto max-h-[70dvh] w-full object-contain" />
        )}
        {images.length > 1 && <p className="mt-2 text-center text-sm text-stone-600">Svep åt sidan eller använd knapparna för att bläddra mellan bilderna.</p>}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          {images.length > 1 && <div className="flex gap-2"><button type="button" onClick={() => move(-1)} className="btn-secondary" aria-label="Visa föregående bild">← Föregående</button><button type="button" onClick={() => move(1)} className="btn-secondary" aria-label="Visa nästa bild">Nästa →</button></div>}
          <a href={current.url} target="_blank" rel="noopener noreferrer" className="btn-secondary">Öppna originalbild (ny flik)</a>
        </div>
      </>}
    </dialog>
  </>;
}
