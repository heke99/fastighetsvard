"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { normalizeSavedSearch, validSearchRange, savedSearchReceiptId } from "@/lib/saved-search";

import { useChangedFilters, ApplyFilters } from "./GuestSaveSearchLink";

export function SaveSearchButton({ criteria, initiallySaved = false, scope }: { criteria: Record<string, string>; initiallySaved?: boolean; scope: string }) {
  const changed = useChangedFilters(criteria);
  const router = useRouter();
  const [saved, setSaved] = useOptimistic(initiallySaved);
  const [refreshing, startTransition] = useTransition();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestInFlight = useRef(false);
  const statusRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    async function refreshSavedStatus() {
      if (document.visibilityState !== "visible" || requestInFlight.current || refreshing || statusRequest.current) return;
      const request = new AbortController();
      statusRequest.current = request;
      try {
        const response = await fetch("/api/auth/saved-searches/status", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ criteria }),
          signal: request.signal,
        });
        const status = await response.json().catch(() => null);
        if (request.signal.aborted) return;
        // Only re-render the server page if its saved state or session changed.
        if (response.status === 401 || (response.ok && typeof status?.saved === "boolean" && (status.saved !== saved || status.scope !== scope))) {
          startTransition(() => router.refresh());
        }
      } catch {
        // Preserve the last confirmed state while offline. Retry on the next visit.
      } finally {
        if (statusRequest.current === request) statusRequest.current = null;
      }
    }
    document.addEventListener("visibilitychange", refreshSavedStatus);
    return () => {
      document.removeEventListener("visibilitychange", refreshSavedStatus);
      statusRequest.current?.abort();
      statusRequest.current = null;
    };
  }, [router, criteria, saved, refreshing, scope]);

  async function save() {
    if (requestInFlight.current || saved || refreshing) return;
    const form = document.getElementById("listing-filters");
    if (form instanceof HTMLFormElement) {
      if (!form.reportValidity()) return;
      const visible = { ...Object.fromEntries(new FormData(form)), basePath: criteria.basePath };
      if (!validSearchRange(visible)) {
        setError("Kontrollera att det lägsta beloppet inte överstiger det högsta.");
        return;
      }
      if (JSON.stringify(normalizeSavedSearch(visible)) !== JSON.stringify(normalizeSavedSearch(criteria))) {
        setError("Använd de ändrade filtren innan du sparar sökningen.");
        return;
      }
    }
    statusRequest.current?.abort();
    requestInFlight.current = true;
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/saved-searches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `Sökning ${new Date().toLocaleDateString("sv-SE")}`,
          criteria,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !savedSearchReceiptId(result?.data)) throw new Error();
      startTransition(() => {
        setSaved(true);
        router.refresh();
      });
    } catch {
      setError("Kunde inte spara sökningen. Försök igen.");
    } finally {
      requestInFlight.current = false;
      setPending(false);
    }
  }

  if (changed) return <ApplyFilters />;
  return (
    <div className="mt-3">
      <button type="button" onClick={save} disabled={saved || pending || refreshing} className="btn-secondary w-full">
        {saved ? "Sökningen är sparad" : pending ? "Sparar sökningen …" : "Spara sökning"}
      </button>
      {error && <p role="alert" className="form-error">{error}</p>}
      {saved && (
        <p role="status" className="mt-1.5 text-sm text-stone-600">
          Öppna sökningen igen från <Link href="/mina-sidor/bevakningar" className="underline">Sparade sökningar</Link>.
        </p>
      )}
    </div>
  );
}
