"use client";

import { useActionState, useId } from "react";
import { deleteListingMediaAction, setListingMediaCoverAction } from "@/app/admin/actions";
import { updateListingMediaCaptionAction } from "@/app/admin/listing-media-actions";
import { LISTING_MEDIA_CAPTION_MAX } from "@/lib/listing-upload";
import type { AdminFormState } from "@/app/admin/actions";

const initialState: AdminFormState = { status: "idle" };

export interface ListingMediaItem {
  id: string;
  kind: string;
  url: string;
  caption: string | null;
  sortOrder: number;
}

function MediaActions({ media, isCover }: { media: ListingMediaItem; isCover: boolean }) {
  const captionId = useId();
  const [deleteState, deleteAction, deletePending] = useActionState(deleteListingMediaAction, initialState);
  const [captionState, captionAction, captionPending] = useActionState(updateListingMediaCaptionAction, initialState);
  const [coverState, coverAction, coverPending] = useActionState(setListingMediaCoverAction, initialState);
  const message =
    deleteState.status === "error" ? deleteState.message : coverState.status === "error" ? coverState.message : null;

  return (
    <div className="space-y-1">
      <form action={captionAction} className="space-y-1">
        <input type="hidden" name="mediaId" value={media.id} />
        <label htmlFor={captionId} className="text-xs font-medium text-stone-700">Alternativtext</label>
        <input key={media.caption} id={captionId} name="caption" defaultValue={media.caption ?? ""}
          placeholder="Beskriv vad bilden visar" maxLength={LISTING_MEDIA_CAPTION_MAX} className="input text-xs" />
        <button type="submit" disabled={captionPending} className="text-xs font-medium text-brand-700 underline disabled:opacity-60">
          {captionPending ? "Sparar …" : "Spara alternativtext"}
        </button>
        {captionState.message && (
          <p role={captionState.status === "error" ? "alert" : "status"}
            className={`text-xs ${captionState.status === "error" ? "text-red-700" : "text-brand-700"}`}>
            {captionState.message}
          </p>
        )}
      </form>
      <div className="flex flex-wrap gap-2">
        {media.kind === "IMAGE" && !isCover && (
          <form action={coverAction}>
            <input type="hidden" name="mediaId" value={media.id} />
            <button
              type="submit"
              disabled={coverPending}
              className="text-xs font-medium text-brand-700 underline disabled:opacity-60"
            >
              {coverPending ? "Sätter …" : "Gör till omslag"}
            </button>
          </form>
        )}
        <form action={deleteAction}>
          <input type="hidden" name="mediaId" value={media.id} />
          <button
            type="submit"
            disabled={deletePending}
            className="text-xs font-medium text-red-700 underline disabled:opacity-60"
          >
            {deletePending ? "Tar bort …" : "Ta bort"}
          </button>
        </form>
      </div>
      {message && (
        <p role="alert" className="text-xs text-red-700">{message}</p>
      )}
    </div>
  );
}

/**
 * Bildhantering för ett objekts annonser: förhandsvisning, omslagsbild och
 * borttagning. Borttagningen tar bort både databasposten och filen i Storage.
 */
export function ListingMediaManager({ media }: { media: ListingMediaItem[] }) {
  if (media.length === 0) {
    return <p className="text-xs text-stone-500">Inga bilder uppladdade ännu.</p>;
  }

  const coverId = media.find((item) => item.kind === "IMAGE")?.id;
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {media.map((item) => (
        <li key={item.id} className="space-y-1">
          <div className="relative aspect-[4/3] overflow-hidden rounded-lg border border-stone-200 bg-stone-50">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={item.url}
              alt={item.caption ?? (item.kind === "FLOORPLAN" ? "Planritning" : "Objektsbild")}
              loading="lazy"
              width={320}
              height={240}
              className="h-full w-full object-cover"
            />
            {item.id === coverId && (
              <span className="absolute left-1 top-1 rounded bg-brand-700 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                Omslag
              </span>
            )}
          </div>
          <p className="truncate text-xs text-stone-600" title={item.caption ?? ""}>
            {item.kind === "FLOORPLAN" ? "Planritning" : "Bild"}
            {item.caption ? ` · ${item.caption}` : ""}
          </p>
          <MediaActions media={item} isCover={item.id === coverId} />
        </li>
      ))}
    </ul>
  );
}
