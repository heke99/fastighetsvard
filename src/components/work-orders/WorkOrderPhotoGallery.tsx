"use client";

import { useId, useRef, useState } from "react";
import { WORK_ORDER_PHOTO_PHASES, workOrderPhotoUrl, type WorkOrderPhoto } from "@/lib/work-order-photos";

export function WorkOrderPhotoGallery({ workOrderId, photos }: { workOrderId: string; photos: WorkOrderPhoto[] }) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<WorkOrderPhoto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  return <>
    <div className="grid gap-4 md:grid-cols-2">{Object.entries(WORK_ORDER_PHOTO_PHASES).map(([phase, label]) => {
      const group = photos.filter(photo => photo.phase === phase);
      return <section key={phase} aria-labelledby={`${id}-${phase}`} className="min-w-0 rounded-lg border border-stone-200 p-4">
        <h3 id={`${id}-${phase}`} className="font-semibold">{label} ({group.length}/5)</h3>
        {group.length ? <ul className="mt-2 space-y-3">{group.map(photo => <li key={photo.id} className="space-y-1 border-t border-stone-100 pt-2">
          <p className="break-all text-sm font-medium">{photo.fileName}</p>
          <p className="text-xs text-stone-600">{Math.max(1, Math.round(photo.sizeBytes / 1024))} kB</p>
          <div className="flex flex-wrap gap-2"><button type="button" className="btn-secondary" aria-label={`Visa ${photo.fileName}`} onClick={() => { setSelected(photo); setLoading(true); setError(false); dialog.current?.showModal(); }}>Visa bild</button><a href={workOrderPhotoUrl(workOrderId, photo.id)} download className="btn-secondary" aria-label={`Ladda ner ${photo.fileName}`}>Ladda ner</a></div>
        </li>)}</ul> : <p className="mt-2 text-sm text-stone-600">Inga bilder sparade ännu.</p>}
      </section>;
    })}</div>
    <dialog ref={dialog} aria-labelledby={`${id}-preview-title`} className="max-h-[95dvh] w-[min(95vw,70rem)] rounded-xl bg-white p-4 backdrop:bg-black/70" onClose={() => setSelected(null)}>
      <div className="mb-3 flex items-center justify-between gap-3"><h2 id={`${id}-preview-title`} className="min-w-0 break-all font-semibold">{selected?.fileName ?? "Arbetsbild"}</h2><button type="button" className="btn-secondary shrink-0" onClick={() => dialog.current?.close()}>Stäng bild</button></div>
      {loading && <p role="status" className="py-4">Hämtar bilden …</p>}
      {error && <p role="alert" className="py-4 text-red-800">Bilden kunde inte hämtas. Stäng förhandsvisningen och försök igen.</p>}
      {selected && <img src={workOrderPhotoUrl(workOrderId, selected.id, true)} alt={`${WORK_ORDER_PHOTO_PHASES[selected.phase]}: ${selected.fileName}`} width={1200} height={900} className="max-h-[75dvh] w-full object-contain" onLoad={() => setLoading(false)} onError={() => { setLoading(false); setError(true); }} />}
    </dialog>
  </>;
}
