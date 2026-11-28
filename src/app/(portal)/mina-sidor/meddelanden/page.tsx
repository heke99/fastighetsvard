import Link from "next/link";
import { redirect } from "next/navigation";
import { getBranding } from "@/lib/branding";
import { getCurrentUser } from "@/lib/auth";
import { AdminPagination, parseAdminPage } from "@/components/admin/AdminPagination";
import { listMyInboxPage } from "@/lib/repositories/portal-inbox";

export const metadata = { title: "Meddelanden" };

export default async function MessagesPage({ searchParams }: {
  searchParams: Promise<{ typ?: string; olasta?: string; sida?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user?.personId) redirect("/logga-in");
  const brand = getBranding();
  const params = await searchParams;
  const kind = params.typ === "notiser" ? "notification" : "message";
  const unreadOnly = params.olasta === "1";
  const page = parseAdminPage(params.sida);
  const { items, total } = await listMyInboxPage(kind, page, unreadOnly);
  const query = { typ: kind === "notification" ? "notiser" : "meddelanden", ...(unreadOnly ? { olasta: "1" } : {}) };
  const backQuery = new URLSearchParams({ ...query, sida: String(page) });

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-stone-900">Meddelanden</h1>
        <p className="mt-1 text-stone-600">Meddelanden och notiser från {brand.brandName}. Öppna ett meddelande för att läsa det.</p>
      </header>
      <nav aria-label="Inkorg" className="flex flex-wrap gap-2">
        <Link href="?typ=meddelanden" className={kind === "message" ? "btn-primary" : "btn-secondary"} aria-current={kind === "message" ? "page" : undefined}>Meddelanden</Link>
        <Link href="?typ=notiser" className={kind === "notification" ? "btn-primary" : "btn-secondary"} aria-current={kind === "notification" ? "page" : undefined}>Notiser</Link>
      </nav>
      <form method="GET" className="flex flex-wrap items-center gap-3">
        <input type="hidden" name="typ" value={query.typ} />
        <label className="flex min-h-11 items-center gap-2 text-sm"><input className="h-5 w-5" name="olasta" type="checkbox" value="1" defaultChecked={unreadOnly} />Visa endast olästa</label>
        <button type="submit" className="btn-secondary">Visa</button>
      </form>
      {items.length === 0 ? (
        <div className="card p-8 text-stone-600">
          <p>{unreadOnly ? "Inga olästa meddelanden i det här urvalet." : "Inga meddelanden på den här sidan."}</p>
          {unreadOnly && <Link className="mt-3 inline-flex text-brand-700 underline" href={`?typ=${query.typ}`}>Visa även lästa</Link>}
        </div>
      ) : (
        <ul className="card divide-y divide-stone-100">
          {items.map(item => (
            <li key={item.id}>
              <Link prefetch={false} href={`/mina-sidor/meddelanden/${encodeURIComponent(item.id)}?${backQuery}`} className="block space-y-2 rounded-lg p-5 hover:bg-stone-50">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="min-w-0 break-words font-semibold text-stone-900">{item.title}</h2>
                  {!item.readAt && <span className="badge bg-brand-100 text-brand-800">Oläst</span>}
                </div>
                <p className="line-clamp-2 break-words text-sm text-stone-600">{item.body}</p>
                <time dateTime={item.createdAt} className="block text-xs text-stone-600">{new Date(item.createdAt).toLocaleString("sv-SE", { timeZone: "Europe/Stockholm" })}</time>
                <span className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700">Öppna {kind === "notification" ? "notisen" : "meddelandet"} →</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <AdminPagination page={page} total={total} query={query} />
    </div>
  );
}
