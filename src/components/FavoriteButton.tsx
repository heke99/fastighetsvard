"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { favoriteResponseMatches, favoriteUpdates } from "@/lib/favorite-updates";
import { favoriteChanged, watchFavorites } from "@/lib/favorite-refresh";
import { favoriteLoginHref } from "@/lib/favorite-login";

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

  useEffect(() => watchFavorites(() => router.refresh()), [router]);

  useEffect(() => {
    setFavorite(initialFavorite);
  }, [initialFavorite, listingId]);

  useEffect(() => {
    setError(null);
    return favoriteUpdates.subscribe(listingId, update => {
    setPending(update.pending);
    if (update.pending) setError(null);
    if (update.favorite !== undefined) setFavorite(update.favorite);
    if (update.error) setError(update.error);
    });
  }, [listingId]);

  async function toggle() {
    if ((removeOnly && !favorite) || !favoriteUpdates.begin(listingId)) return;
    const desired = !favorite;
    try {
      const response = await fetch("/api/auth/favorites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listingId, favorite: desired }),
      });
      if (response.status === 401) {
        router.push(favoriteLoginHref(listingHref));
        return;
      }
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (!favoriteResponseMatches(result, desired)) throw new Error();
      favoriteUpdates.resolve(listingId, desired);
      favoriteChanged(() => router.refresh());
    } catch {
      favoriteUpdates.fail(listingId,"Kunde inte uppdatera favoriten. Kontrollera listan och försök igen.");
    } finally {
      favoriteUpdates.end(listingId);
    }
  }

  if (removeOnly) {
    return (
      <div>
        <button type="button" onClick={toggle} disabled={pending || !favorite} aria-busy={pending} className="btn-secondary">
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
        aria-busy={pending}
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
