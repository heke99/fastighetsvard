"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { normalizeSavedSearch, validSearchRange, savedSearchReceiptId } from "@/lib/saved-search";

import { useChangedFilters, ApplyFilters } from "./GuestSaveSearchLink";

export function SaveSearchButton({ criteria, initiallySaved = false }: { criteria: Record<string, string>; initiallySaved?: boolean }) {
  const changed = useChangedFilters(criteria);
  const router = useRouter();
  const [saved, setSaved] = useOptimistic(initiallySaved);
  const [refreshing, startTransition] = useTransition();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestInFlight = useRef(false);

  useEffect(() => {
    function refreshSavedStatus() {
      if (document.visibilityState === "visible") router.refresh();
    }
    document.addEventListener("visibilitychange", refreshSavedStatus);
    return () => document.removeEventListener("visibilitychange", refreshSavedStatus);
  }, [router]);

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
