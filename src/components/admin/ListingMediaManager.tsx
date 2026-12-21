"use client";

import { useActionState, useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { DangerActionForm } from "@/components/admin/DangerActionForm";
import { deleteListingMediaAction } from "@/app/admin/actions";
import { reorderListingMediaAction, updateListingMediaCaptionAction } from "@/app/admin/listing-media-actions";
import { LISTING_MEDIA_CAPTION_MAX } from "@/lib/listing-upload";
import type { AdminFormState } from "@/app/admin/actions";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";
import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";

const initialState: AdminFormState = { status: "idle" };

export interface ListingMediaItem {
  id: string;
  kind: string;
  url: string;
  caption: string | null;
  captionVersion: number;
  sortOrder: number;
}

function MediaThumbnail({ item }: { item: ListingMediaItem }) {
  const [failed, setFailed] = useState(false);
  return failed ? <span className="flex h-full items-center justify-center p-3 text-center text-sm text-stone-700">Bilden kunde inte visas. Öppna för att försöka igen.</span> : <img src={item.url} alt={item.caption ?? (item.kind === "FLOORPLAN" ? "Planritning" : "Objektsbild")} loading="lazy" width={320} height={240} className="h-full w-full object-cover" onError={() => setFailed(true)} />;
}

function MediaPreview({ item }: { item: ListingMediaItem }) {
  const [failed, setFailed] = useState(false);
  return failed ? <div role="alert" className="space-y-3 rounded-lg bg-amber-50 p-4 text-amber-900"><p>Bilden kunde inte visas. Kontrollera anslutningen och försök igen.</p><button type="button" className="btn-secondary" onClick={() => setFailed(false)}>Försök visa bilden igen</button><a href={item.url} target="_blank" rel="noopener noreferrer" className="btn-secondary">Öppna originalbild</a></div> : <img src={item.url} alt={item.caption ?? (item.kind === "FLOORPLAN" ? "Planritning" : "Objektsbild")} className="mx-auto max-h-[75dvh] max-w-full object-contain" onError={() => setFailed(true)} />;
}

function MediaActions({ media, expectedIds, isCover, ordering, setCover }: {
  media: ListingMediaItem;
  expectedIds: string;
  isCover: boolean;
  ordering: boolean;
  setCover: () => void;
}) {
  const captionId = useId();
  const [caption, setCaption] = useState(media.caption ?? "");
  const [saved, setSaved] = useState({ caption: media.caption ?? "", version: media.captionVersion });
  const [conflict, setConflict] = useState<typeof saved | null>(null);
  const captionFeedback = useRef<HTMLParagraphElement>(null);
  const [captionState, captionAction, captionPending] = useActionState(async (previous: AdminFormState, data: FormData): Promise<AdminFormState> => {
    try {
      const result = await updateListingMediaCaptionAction(previous, data);
      const { caption: savedText, captionVersion, captionConflict } = result.data ?? {};
      if ((savedText === null || typeof savedText === "string") && typeof captionVersion === "number") {
        const latest = { caption: savedText ?? "", version: captionVersion };
        if (result.status === "success") {
          setCaption(latest.caption);
          setSaved(latest);
          setConflict(null);
        } else if (captionConflict) {
          setConflict(latest);
        }
      }
      return result;
    }
    catch { return { status: "error", message: "Alternativtexten kunde inte bekräftas. Texten finns kvar. Kontrollera bildens sparade uppgifter innan du försöker igen." }; }
  }, initialState);
  const captionMessage = captionState.data?.captionConflict && !conflict ? null : captionState.message;
  useEffect(() => {
    if (!conflict && caption === saved.caption && media.captionVersion > saved.version) {
      const latest = media.caption ?? "";
      setCaption(latest);
      setSaved({ caption: latest, version: media.captionVersion });
    }
  }, [media.caption, media.captionVersion, conflict, caption, saved]);
  useEffect(() => { if (captionState.status === "error") captionFeedback.current?.focus(); }, [captionState]);

  function resolveConflict(useSavedCaption: boolean) {
    if (!conflict) return;
    if (useSavedCaption) setCaption(conflict.caption);
    setSaved(conflict);
    setConflict(null);
  }

  return (
    <div className="space-y-1">
      <UnsavedChangesGuard dirty={caption !== saved.caption} busy={captionPending} />
      <form ref={preserveControlledForm} action={captionAction} aria-busy={captionPending} className="space-y-1">
        <input type="hidden" name="mediaId" value={media.id} />
        <input type="hidden" name="expectedCaptionVersion" value={saved.version} />
        <label htmlFor={captionId} className="text-xs font-medium text-stone-700">Alternativtext</label>
        <input id={captionId} name="caption" value={caption} onChange={event => setCaption(event.target.value)} disabled={captionPending}
          placeholder="Beskriv vad bilden visar" maxLength={LISTING_MEDIA_CAPTION_MAX} className="input text-xs" />
        <button type="submit" disabled={captionPending || conflict !== null} className="btn-secondary min-h-11 text-brand-700 disabled:opacity-60">
          {captionPending ? "Sparar …" : "Spara alternativtext"}
        </button>
        {captionMessage && (
          <p ref={captionFeedback} tabIndex={-1} role={captionState.status === "error" ? "alert" : "status"}
            className={`text-xs ${captionState.status === "error" ? "text-red-700" : "text-brand-700"}`}>
            {captionMessage}
          </p>
        )}
        {conflict && (
          <div className="space-y-2 rounded-lg bg-amber-50 p-3 text-sm text-stone-700">
            <p className="font-medium">Sparad alternativtext</p>
            <p className="break-words">{conflict.caption || "Ingen alternativtext"}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-secondary" onClick={() => resolveConflict(true)}>Använd sparad text</button>
              <button type="button" className="btn-secondary" onClick={() => resolveConflict(false)}>Behåll mitt utkast</button>
            </div>
          </div>
        )}
        {captionState.status === "error" && <SessionRecoveryNotice message={captionMessage ?? undefined} />}
      </form>
      <div className="flex flex-wrap gap-2">
        {media.kind === "IMAGE" && !isCover && (
          <button type="button" disabled={ordering} onClick={setCover}
            className="btn-secondary min-h-11 text-brand-700 disabled:opacity-60">
            Gör till omslag
          </button>
        )}
        <DangerActionForm key={expectedIds} action={deleteListingMediaAction} label="Ta bort"
          confirmTitle="Ta bort filen permanent?"
          confirmDescription="Filen tillhör objektet och kan användas i flera annonser. Den tas bort från samtliga. Åtgärden går inte att ångra."
          fields={{ mediaId: media.id, expectedIds, confirmMediaRemoval: "1" }} />
      </div>
    </div>
  );
}

/**
 * Bildhantering för ett objekts annonser: förhandsvisning, omslagsbild och
 * borttagning. Borttagningen tar bort både databasposten och filen i Storage.
 */
export function ListingMediaManager({ media, unitId }: { media: ListingMediaItem[]; unitId: string }) {
  const router = useRouter();
  const [ordering, setOrdering] = useState(false);
  const [refreshing, refreshOrder] = useTransition();
  const orderBusy = ordering || refreshing;
  const [orderResult, setOrderResult] = useState<AdminFormState>(initialState);
  const orderFeedback = useRef<HTMLParagraphElement>(null);
  const [preview, setPreview] = useState<ListingMediaItem | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => { if (orderResult.status === "error") orderFeedback.current?.focus(); }, [orderResult]);

  async function saveOrder(next: string[]) {
    if (orderBusy) return;
    const data = new FormData();
    data.set("unitId", unitId);
    data.set("expectedIds", JSON.stringify(media.map(item => item.id)));
    data.set("mediaIds", JSON.stringify(next));
    setOrdering(true);
    try {
      const result = await reorderListingMediaAction(initialState, data);
      setOrderResult(result);
      if (result.status === "success") refreshOrder(() => router.refresh());
    } catch {
      setOrderResult({ status: "error", message: "Bildordningen kunde inte bekräftas. Ladda om sidan och kontrollera den sparade ordningen innan du försöker igen." });
    }
    finally { setOrdering(false); }
  }

  function neighbor(index: number, direction: -1 | 1) {
    for (let i = index + direction; i >= 0 && i < media.length; i += direction) {
      if (media[i].kind === media[index].kind) return i;
    }
    return -1;
  }

  function move(index: number, direction: -1 | 1) {
    const target = neighbor(index, direction);
    if (target < 0) return;
    const next = media.map(item => item.id);
    [next[index], next[target]] = [next[target], next[index]];
    void saveOrder(next);
  }

  function setCover(id: string) {
    const otherIds = media.filter(item => item.id !== id).map(item => item.id);
    void saveOrder([id, ...otherIds]);
  }
  if (media.length === 0) {
    return <p className="text-xs text-stone-500">Inga bilder uppladdade ännu.</p>;
  }

  const expectedIds = JSON.stringify(media.map(item => item.id));
  const coverId = media.find((item) => item.kind === "IMAGE")?.id;
  return (
    <div className="space-y-3">
    <UnsavedChangesGuard dirty={false} busy={orderBusy} />
    <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Bilder och planritningar tillhör objektet. Ändringar av omslag, ordning, alternativtext och bilder påverkar även objektets andra annonser, inklusive publicerade annonser.</p>
    <p className="text-sm text-stone-600">Öppna en bild för att förstora den. Foton och planritningar flyttas inom respektive grupp. Den första bilden används som omslag.</p>
    {orderResult.message && <p ref={orderFeedback} tabIndex={-1} role={orderResult.status === "error" ? "alert" : "status"} className={orderResult.status === "error" ? "text-sm text-red-800" : "text-sm text-brand-800"}>{orderResult.message}</p>}
    {orderResult.status === "error" && <SessionRecoveryNotice message={orderResult.message} />}
    <ul className="grid gap-4 sm:grid-cols-2" aria-busy={orderBusy}>
      {media.map((item, index) => (
        <li key={item.id} className="space-y-1">
          <button type="button" aria-label={`Förstora ${item.caption || (item.kind === "FLOORPLAN" ? "planritning" : `bild ${index + 1}`)}`} className="relative block aspect-[4/3] w-full overflow-hidden rounded-lg border border-stone-200 bg-stone-50"
            onClick={() => { setPreview(item); dialog.current?.showModal(); }}>
            <MediaThumbnail key={item.url} item={item} />
            {item.id === coverId && (
              <span className="absolute left-1 top-1 rounded bg-brand-700 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                Omslag
              </span>
            )}
          </button>
          <p className="truncate text-xs text-stone-600" title={item.caption ?? ""}>
            {item.kind === "FLOORPLAN" ? "Planritning" : "Bild"}
            {item.caption ? ` · ${item.caption}` : ""}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={orderBusy || neighbor(index, -1) < 0} onClick={() => move(index, -1)} className="btn-secondary" aria-label={`Flytta bild ${index + 1} bakåt i ordningen`}>← Flytta bakåt</button>
            <button type="button" disabled={orderBusy || neighbor(index, 1) < 0} onClick={() => move(index, 1)} className="btn-secondary" aria-label={`Flytta bild ${index + 1} framåt i ordningen`}>Flytta framåt →</button>
          </div>
          <MediaActions expectedIds={expectedIds} media={item} isCover={item.id === coverId} ordering={orderBusy} setCover={() => setCover(item.id)} />
        </li>
      ))}
    </ul>
    <dialog ref={dialog} aria-label="Förstorad bild" className="max-h-[95dvh] w-[95vw] max-w-5xl rounded-xl bg-white p-4 backdrop:bg-black/70" onClose={() => setPreview(null)}>
      <form method="dialog" className="mb-3 flex justify-end"><button className="btn-secondary" autoFocus>Stäng bild</button></form>
      {preview && <MediaPreview key={`${preview.id}:${preview.url}`} item={preview} />}
    </dialog>
    </div>
  );
}
