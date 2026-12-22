import { QueryForm } from "@/components/QueryForm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getBranding } from "@/lib/branding";
import { getCurrentUser } from "@/lib/auth";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { utcTimestampForClient } from "@/lib/utc-timestamp";
import { AdminPagination, parseAdminPage } from "@/components/admin/AdminPagination";
import { INBOX_PAGE_SIZE, getMyInboxUnreadCounts, inboxContextLabels, inboxFilters, listMyInboxPage, type InboxItem } from "@/lib/repositories/portal-inbox";

export const metadata = { title: "Meddelanden" };

export default async function MessagesPage({ searchParams }: {
  searchParams: Promise<{ typ?: string; olasta?: string; sida?: string | string[]; q?: string; arendetyp?: string; arende?: string; viktigt?: string }>;
}) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.personId) redirect("/logga-in");
  const brand = getBranding();
  const params = await searchParams;
  const counts = await getMyInboxUnreadCounts();
  const openNotifications = !params.typ && !params.arende && !params.q && !params.viktigt && counts.messages === 0 && counts.notifications > 0;
  const kind = params.typ === "notiser" || openNotifications ? "notification" : "message";
  const unreadOnly = params.olasta === "1";
  const page = parseAdminPage(params.sida);
  const filters = inboxFilters(params);
  const { items, total } = await listMyInboxPage(kind, page, unreadOnly, filters);
  const query = { typ: kind === "notification" ? "notiser" : "meddelanden", ...(unreadOnly ? { olasta: "1" } : {}),
    ...(filters.search ? { q: filters.search } : {}), ...(filters.importantOnly ? { viktigt: "1" } : {}),
    ...(filters.entityType && filters.entityId ? { arendetyp: filters.entityType, arende: filters.entityId } : {}) };
  const last = Math.max(1, Math.ceil(total / INBOX_PAGE_SIZE));
  if (page > last) redirect(`/mina-sidor/meddelanden?${new URLSearchParams({ ...query, sida: String(last) })}`);
  const groups = new Map<string, InboxItem[]>();
  for (const item of items) {
    const key = item.relatedEntityType && item.relatedEntityId ? `${item.relatedEntityType}:${item.relatedEntityId}` : "other";
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const includeRead = new URLSearchParams(query);
  includeRead.delete("olasta");
  const backQuery = new URLSearchParams({ ...query, sida: String(page) });

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-stone-900">Meddelanden</h1>
        <p className="mt-1 text-stone-600">Meddelanden och aviseringar från {brand.brandName}. Öppna ett meddelande för att läsa det.</p>
      </header>
      <nav aria-label="Inkorg" className="flex flex-wrap gap-2">
        <Link href="?typ=meddelanden" className={kind === "message" ? "btn-primary" : "btn-secondary"} aria-current={kind === "message" ? "page" : undefined}>Meddelanden ({counts.messages} olästa)</Link>
        <Link href="?typ=notiser" className={kind === "notification" ? "btn-primary" : "btn-secondary"} aria-current={kind === "notification" ? "page" : undefined}>Notiser ({counts.notifications} olästa)</Link>
      </nav>
      <QueryForm key={new URLSearchParams(query).toString()} autoComplete="off" className="card flex flex-wrap items-end gap-3 p-4">
        <input type="hidden" name="typ" value={query.typ} />
        {filters.entityType && <input type="hidden" name="arendetyp" value={filters.entityType} />}
        {filters.entityId && <input type="hidden" name="arende" value={filters.entityId} />}
        <div className="w-full min-w-0 basis-full sm:flex-1 sm:basis-0"><label htmlFor="inbox-search" className="label">Sök ämne eller text</label><input id="inbox-search" name="q" type="search" maxLength={120} defaultValue={filters.search} className="input" /></div>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input className="h-5 w-5" name="viktigt" type="checkbox" value="1" defaultChecked={filters.importantOnly} />Endast viktig information</label>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input className="h-5 w-5" name="olasta" type="checkbox" value="1" defaultChecked={unreadOnly} />Visa endast olästa</label>
        <button type="submit" className="btn-secondary">Visa</button>
      </QueryForm>
      {(filters.search || filters.entityId || filters.importantOnly || unreadOnly) && <Link href={`?typ=${query.typ}`} className="btn-secondary">Rensa urval</Link>}
      {filters.entityType && <p className="text-sm text-stone-600">Meddelanden för samma {inboxContextLabels[filters.entityType].toLocaleLowerCase("sv-SE")}.</p>}
      {items.length === 0 ? (
        <div className="card p-8 text-stone-600">
          <p>{unreadOnly ? "Inga olästa meddelanden i det här urvalet." : "Inga meddelanden på den här sidan."}</p>
          {unreadOnly && <Link className="mt-3 inline-flex min-h-11 min-w-11 items-center text-brand-700 underline" href={`?${includeRead}`}>Visa även lästa</Link>}
        </div>
      ) : (
        <div className="space-y-5">
          {Array.from(groups, ([key, group]) => <section key={key} className="space-y-2" aria-label={key === "other" ? "Övriga meddelanden" : `Konversation om ${inboxContextLabels[group[0].relatedEntityType!] ?? "ärende"}`}>
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{key === "other" ? "Övriga meddelanden" : inboxContextLabels[group[0].relatedEntityType!] ?? "Ärende"}</h2>
              {key !== "other" && !filters.entityId && <Link className="inline-flex min-h-11 items-center text-sm text-brand-700 underline" href={`?${new URLSearchParams({ typ: query.typ, arendetyp: group[0].relatedEntityType!, arende: group[0].relatedEntityId! })}`}>Visa hela konversationen</Link>}
            </div>
            <ul className="card divide-y divide-stone-100">
          {group.map(item => (
            <li key={item.id}>
              <Link prefetch={false} href={`/mina-sidor/meddelanden/${encodeURIComponent(item.id)}?${backQuery}`} className="block space-y-2 rounded-lg p-5 hover:bg-stone-50">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="min-w-0 break-words font-semibold text-stone-900">{item.title}</h3>
                  {item.isImportant && <span className="badge bg-amber-100 text-amber-900">Viktig information</span>}
                  {!item.readAt && <span className="badge bg-brand-100 text-brand-800">Oläst</span>}
                </div>
                <p className="line-clamp-2 break-words text-sm text-stone-600">{item.body}</p>
                <time dateTime={utcTimestampForClient(item.createdAt)} className="block text-xs text-stone-600">{formatViewingDateTime(item.createdAt)}</time>
                <span className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700">Öppna {kind === "notification" ? "notisen" : "meddelandet"} →</span>
              </Link>
            </li>
          ))}
            </ul>
          </section>)}
          {total > 50 && <p className="text-sm text-stone-600">Här visas meddelandena på den här sidan. Öppna hela konversationen för att läsa även äldre meddelanden om samma ärende.</p>}
        </div>
      )}
      <AdminPagination page={page} total={total} query={query} />
    </div>
  );
}
