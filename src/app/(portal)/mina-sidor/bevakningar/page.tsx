import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getMySavedSearch, listMySavedSearchPage } from "@/lib/repositories/portal-records";
import { AdminPagination, parseAdminPage } from "@/components/admin/AdminPagination";
import { describeSavedSearch, normalizeSavedSearch, savedSearchHref, isRetiredSavedSearch } from "@/lib/saved-search";
import { DeleteSavedSearchButton } from "./DeleteSavedSearchButton";
import { SavedSearchEditor } from "./SavedSearchEditor";

export const metadata = { title: "Sparade sökningar" };

export default async function SavedSearchesPage({ searchParams }: { searchParams: Promise<{ sida?: string | string[]; redigera?: string; sparad?: string }> }) {
  const user = await getCurrentUser();
  if (!user?.personId) redirect("/logga-in");

  const params = await searchParams;
  const page = parseAdminPage(params.sida);
  if (params.redigera) {
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(params.redigera)) notFound();
    const search = await getMySavedSearch(user.personId, params.redigera);
    if (!search || isRetiredSavedSearch(search.criteria ?? {})) notFound();
    return <div className="space-y-6"><Link className="btn-secondary" href={`/mina-sidor/bevakningar?sida=${page}`}>Till sparade sökningar</Link><h1 className="text-2xl font-bold">Ändra sparad sökning</h1><SavedSearchEditor search={{ ...search, criteria: normalizeSavedSearch(search.criteria) }} page={page} /></div>;
  }
  const { items: searches, total } = await listMySavedSearchPage(user.personId, page);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-stone-900">Sparade sökningar</h1>
        <p className="mt-1 text-stone-500">
          Öppna dina sparade sökningar för att se aktuella objekt som matchar filtren.
        </p>
      </header>
      {params.sparad === "1" && <p role="status" className="rounded-lg bg-brand-50 p-3 text-brand-800">Din sökning har sparats.</p>}
      {searches.length === 0 ? (
        <div className="card p-10 text-center">
          <p className="font-semibold text-stone-700">{page > 1 ? "Inga sparade sökningar på den här sidan." : "Du har inga sparade sökningar."}</p>
          <p className="mt-1 text-sm text-stone-500">
            Använd &quot;Spara sökning&quot; när du har valt de filter du vill spara.
          </p>
          <Link href="/lediga-bostader" className="btn-primary mt-4">Sök bostad</Link>
          {page > 1 && <Link href="/mina-sidor/bevakningar" className="btn-secondary mt-4">Till första sidan</Link>}
        </div>
      ) : (
        <ul className="space-y-3">
          {searches.map((s) => {
            const criteria = normalizeSavedSearch(s.criteria ?? {});
            const retired = isRetiredSavedSearch(criteria);
            const filterText = describeSavedSearch(criteria);
            return (
              <li key={s.id} className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="break-words font-semibold text-stone-900">{retired ? 'Äldre sökning' : s.name}</p>
                  <p className="break-words text-sm text-stone-500">{filterText}</p>
                  <p className="mt-2 text-xs text-stone-600">Du kan öppna din sparade sökning här. Vi skickar inte automatiska mejl eller SMS för den.</p>
                </div>
                <div className="grid min-w-0 grid-cols-1 gap-2 sm:w-56 sm:shrink-0">
                  {!retired && <><Link href={savedSearchHref(criteria)} className="btn-secondary w-full">Visa träffar</Link>
                  <Link href={`?sida=${page}&redigera=${encodeURIComponent(s.id)}`} className="btn-secondary w-full">Ändra namn och filter</Link></>}
                  <DeleteSavedSearchButton id={s.id} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <AdminPagination page={page} total={total} />
    </div>
  );
}
