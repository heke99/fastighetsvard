"use client";

import { useRef, useState } from "react";

type Attachment = { id: string; fileName: string; mimeType: string; sizeBytes?: number };
const imageTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);
const url = (id: string) => `/admin/felanmalan/bilaga/${encodeURIComponent(id)}`;

export function MaintenanceAttachments({ attachments }: { attachments: Attachment[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<Attachment | null>(null);
  if (!attachments.length) return null;
  return <section className="mt-4 space-y-3" aria-label="Ärendets bilagor">
    <h3 className="font-semibold">Bilagor ({attachments.length})</h3>
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{attachments.map(attachment => <li key={attachment.id} className="rounded-lg border border-stone-200 p-3">
      {imageTypes.has(attachment.mimeType) && <button type="button" className="mb-2 block w-full overflow-hidden rounded-lg border border-stone-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-700" aria-label={`Förstora ${attachment.fileName}`} onClick={() => { setSelected(attachment); dialog.current?.showModal(); }}><img src={`${url(attachment.id)}?visning=bild`} alt={attachment.fileName} loading="lazy" width={320} height={240} className="aspect-[4/3] w-full object-cover" /></button>}
      <a href={url(attachment.id)} className="inline-flex min-h-11 items-center break-all text-sm font-medium text-brand-700 underline">Ladda ner {attachment.fileName}</a>{attachment.sizeBytes != null && <p className="text-xs text-stone-600">{Math.max(1, Math.round(attachment.sizeBytes / 1024))} kB</p>}
    </li>)}</ul>
    <dialog ref={dialog} aria-labelledby="attachment-preview-title" className="max-h-[95dvh] w-[min(95vw,70rem)] rounded-xl bg-white p-4 backdrop:bg-black/70" onClose={() => setSelected(null)}>
      <div className="mb-3 flex items-center justify-between gap-3"><h2 id="attachment-preview-title" className="break-all font-semibold">{selected?.fileName ?? "Bildförhandsvisning"}</h2><button type="button" className="btn-secondary shrink-0" onClick={() => dialog.current?.close()}>Stäng bild</button></div>
      {selected && <img src={`${url(selected.id)}?visning=bild`} alt={selected.fileName} width={1200} height={900} className="max-h-[75dvh] w-full object-contain" />}
    </dialog>
  </section>;
}
