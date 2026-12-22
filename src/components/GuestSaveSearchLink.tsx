"use client";
import Link from "next/link";
import { useState, useEffect } from "react";
import { normalizeSavedSearch, validSearchRange } from "@/lib/saved-search";

export function useChangedFilters(criteria: Record<string, string>) {
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    const form = document.getElementById("listing-filters");
    if (!(form instanceof HTMLFormElement)) return;
    const applied = JSON.stringify(normalizeSavedSearch(criteria));
    const compare = () => {
      const current = { ...Object.fromEntries(new FormData(form)), basePath: criteria.basePath };
      setChanged(!validSearchRange(current) || JSON.stringify(normalizeSavedSearch(current)) !== applied);
    };
    compare();
    form.addEventListener("input", compare);
    form.addEventListener("change", compare);
    window.addEventListener("pageshow", compare);
    return () => {
      form.removeEventListener("input", compare);
      form.removeEventListener("change", compare);
      window.removeEventListener("pageshow", compare);
    };
  }, [criteria]);
  return changed;
}

export function ApplyFilters() {
  return <div className="mt-3" role="status">
    <p className="text-sm">Ändringar ej tillämpade. Filtrera innan du sparar sökningen.</p>
    <button className="btn-secondary mt-2 w-full" type="submit" form="listing-filters">Tillämpa ändringar</button>
  </div>;
}

export function GuestSaveSearchLink({criteria, searchHref}: {criteria: Record<string, string>; searchHref: string}) {
  if (useChangedFilters(criteria)) return <ApplyFilters />;
  return <Link href={`/logga-in?${new URLSearchParams({next:searchHref})}`} className="btn-secondary mt-3 w-full">Logga in för att spara sökningen</Link>;
}
