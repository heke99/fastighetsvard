"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const favoriteUpdateEvent = "faddebo:favorite-update";
const pendingListingIds = new Set<string>();
type FavoriteUpdate = { listingId: string; pending: boolean; favorite?: boolean };

function publishFavoriteUpdate(update: FavoriteUpdate) {
  window.dispatchEvent(new CustomEvent(favoriteUpdateEvent, { detail: update }));
}

export function FavoriteButton({
  listingId,
  listingHref,
  initialFavorite,
  removeOnly = false,
}: {
  listingId: string;
  listingHref: string;
  initialFavorite: boolean;
  removeOnly?: boolean;
}) {
  const [favorite, setFavorite] = useState(initialFavorite);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  useEffect(() => {
    setFavorite(initialFavorite);
  }, [initialFavorite, listingId]);

  useEffect(() => {
    function synchronize(event: Event) {
      const update = (event as CustomEvent<FavoriteUpdate>).detail;
      if (update.listingId !== listingId) return;
      setPending(update.pending);
      if (update.pending) setError(null);
      if (update.favorite !== undefined) setFavorite(update.favorite);
    }
    setPending(pendingListingIds.has(listingId));
    window.addEventListener(favoriteUpdateEvent, synchronize);
    return () => window.removeEventListener(favoriteUpdateEvent, synchronize);
  }, [listingId]);

  async function toggle() {
    if (pendingListingIds.has(listingId)) return;
    pendingListingIds.add(listingId);
    publishFavoriteUpdate({ listingId, pending: true });
    try {
      const response = await fetch("/api/auth/favorites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listingId, favorite: !favorite }),
      });
      if (response.status === 401) {
        router.push(`/logga-in?${new URLSearchParams({ next: listingHref })}`);
        return;
      }
      if (!response.ok) throw new Error();
      const { favorite: nextFavorite } = await response.json();
      if (typeof nextFavorite !== "boolean") throw new Error();
      publishFavoriteUpdate({ listingId, pending: true, favorite: nextFavorite });
      router.refresh();
    } catch {
      setError("Kunde inte uppdatera favoriten. Kontrollera listan och försök igen.");
    } finally {
      pendingListingIds.delete(listingId);
      publishFavoriteUpdate({ listingId, pending: false });
    }
  }

  if (removeOnly) {
    return (
      <div>
        <button type="button" onClick={toggle} disabled={pending || !favorite} className="btn-secondary">
          {pending ? "Tar bort …" : "Ta bort favorit"}
        </button>
        {error && <p role="alert" className="form-error">{error}</p>}
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={toggle}
        disabled={pending}
        aria-pressed={favorite}
        aria-label={favorite ? "Ta bort favorit" : "Spara som favorit"}
        className="absolute right-3 top-3 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white/95 shadow-sm transition enabled:hover:scale-110 disabled:opacity-60"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M12 21s-7.5-4.7-9.7-9.2C.8 8.6 2.4 5 5.7 5c2 0 3.4 1.1 4.3 2.6h4c.9-1.5 2.3-2.6 4.3-2.6 3.3 0 4.9 3.6 3.4 6.8C19.5 16.3 12 21 12 21Z"
            fill={favorite ? "#dc2626" : "none"}
            stroke={favorite ? "#dc2626" : "#57534e"}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {error && (
        <p role="alert" className="absolute inset-x-3 bottom-3 z-10 rounded-lg bg-white p-2 text-sm font-medium text-red-800 shadow-sm">
          {error}
        </p>
      )}
    </>
  );
}
