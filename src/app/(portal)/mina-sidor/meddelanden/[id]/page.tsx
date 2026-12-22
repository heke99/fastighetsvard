import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { parseAdminPage } from "@/components/admin/AdminPagination";
import { getCurrentUser } from "@/lib/auth";
import { getBranding } from "@/lib/branding";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { utcTimestampForClient } from "@/lib/utc-timestamp";
import { getMyInboxItem, getMyInboxContext, inboxFilters } from "@/lib/repositories/portal-inbox";
import { InboxReadReceipt } from "../InboxReadReceipt";

export const metadata = { title: "Läs meddelande" };

export default async function InboxItemPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ typ?: string; olasta?: string; sida?: string | string[]; q?: string; arendetyp?: string; arende?: string; viktigt?: string }>;
}) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.personId) redirect("/logga-in");
  const { id } = await params;
  const query = await searchParams;
  const kind = query.typ === "notiser" ? "notification" : "message";
  const item = await getMyInboxItem(kind, id);
  if (!item) notFound();
  const context = await getMyInboxContext(item);
  const filters = inboxFilters(query);
  const backQuery = new URLSearchParams({
    typ: kind === "notification" ? "notiser" : "meddelanden",
    ...(query.olasta === "1" ? { olasta: "1" } : {}),
    sida: String(parseAdminPage(query.sida)),
    ...(filters.search ? { q: filters.search } : {}), ...(filters.importantOnly ? { viktigt: "1" } : {}),
    ...(filters.entityType && filters.entityId ? { arendetyp: filters.entityType, arende: filters.entityId } : {}),
  });
  return (
    <div className="space-y-6">
      <Link className="btn-secondary" href={`/mina-sidor/meddelanden?${backQuery}`}>Till inkorgen</Link>
      <article className="card space-y-4 p-5 sm:p-7">
        <header className="space-y-2">
          {item.isImportant && <span className="badge bg-amber-100 text-amber-900">Viktig information</span>}
          <p className="text-sm text-stone-600">{kind === "notification" ? "Notis" : "Meddelande"} från {item.senderName ?? getBranding().brandName}</p>
          <h1 className="break-words text-2xl font-bold text-stone-900">{item.title}</h1>
          <time dateTime={utcTimestampForClient(item.createdAt)} className="block text-sm text-stone-600">{formatViewingDateTime(item.createdAt)}</time>
        </header>
        <p className="whitespace-pre-wrap break-words leading-relaxed text-stone-800">{item.body}</p>
        {context && ("choices" in context ? <nav className="space-y-2" aria-label="Välj boende">
          <h2 className="font-semibold">Vilket boende vill du öppna?</h2>
          {context.choices.map(link => <div key={link.href}><Link className="btn-secondary" href={link.href}>{link.label}</Link></div>)}
        </nav> : <Link href={context.href} className="btn-primary">{context.label}</Link>)}
        {item.relatedEntityId && !context && <p className="text-sm text-stone-600">Du kan inte längre öppna ärendet eller uppgifterna som meddelandet gäller. Kontakta oss om du behöver hjälp med meddelandet.</p>}
      </article>
      <InboxReadReceipt key={`${kind}-${item.id}`} itemId={item.id} kind={kind} unread={!item.readAt} />
      <p className="text-sm text-stone-600">Gäller frågan en felanmälan? <Link className="text-brand-700 underline" href="/mina-sidor/felanmalan">Öppna ärendet och skriv där</Link>. För andra frågor finns våra <Link className="text-brand-700 underline" href="/kontakt">kontaktuppgifter</Link>.</p>
    </div>
  );
}
