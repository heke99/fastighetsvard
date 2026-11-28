import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { listMySavedSearches } from "@/lib/repositories/portal-records";
import { normalizeSavedSearch, savedSearchHref } from "@/lib/saved-search";
import { DeleteSavedSearchButton } from "./DeleteSavedSearchButton";

export const metadata = { title: "Sparade sökningar" };

export default async function SavedSearchesPage() {
  const user = await getCurrentUser();
  if (!user?.personId) redirect("/logga-in");

  const searches = await listMySavedSearches(user.personId);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-stone-900">Sparade sökningar</h1>
        <p className="mt-1 text-stone-500">
          Öppna dina sparade sökningar för att se aktuella objekt som matchar filtren.
        </p>
      </header>
      {searches.length === 0 ? (
        <div className="card p-10 text-center">
          <p className="font-semibold text-stone-700">Du har inga sparade sökningar.</p>
          <p className="mt-1 text-sm text-stone-500">
            Använd &quot;Spara sökning&quot; när du har valt de filter du vill spara.
          </p>
          <Link href="/lediga-bostader" className="btn-primary mt-4">Sök bostad</Link>
        </div>
      ) : (
        <ul className="space-y-3">
          {searches.map((s) => {
            const criteria = normalizeSavedSearch(s.criteria ?? {});
            const filterText = Object.entries(criteria)
              .filter(([k]) => k !== "basePath" && k !== "sort")
              .map(([k, v]) => `${k}: ${v}`)
              .join(", ");
            return (
              <li key={s.id} className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-semibold text-stone-900">{s.name}</p>
                  <p className="truncate text-sm text-stone-500">{filterText || "Alla publicerade objekt"}</p>
                </div>
                <div className="flex flex-wrap items-start gap-2">
                  <Link href={savedSearchHref(criteria)} className="btn-secondary">Visa träffar</Link>
                  <DeleteSavedSearchButton id={s.id} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
