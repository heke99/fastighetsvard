import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { parseAdminPage } from "@/components/admin/AdminPagination";
import { getCurrentUser } from "@/lib/auth";
import { getBranding } from "@/lib/branding";
import { getMyInboxItem } from "@/lib/repositories/portal-inbox";
import { InboxReadReceipt } from "../InboxReadReceipt";

export const metadata = { title: "Läs meddelande" };

export default async function InboxItemPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ typ?: string; olasta?: string; sida?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user?.personId) redirect("/logga-in");
  const { id } = await params;
  const query = await searchParams;
  const kind = query.typ === "notiser" ? "notification" : "message";
  const item = await getMyInboxItem(kind, id);
  if (!item) notFound();
  const backQuery = new URLSearchParams({
    typ: kind === "notification" ? "notiser" : "meddelanden",
    ...(query.olasta === "1" ? { olasta: "1" } : {}),
    sida: String(parseAdminPage(query.sida)),
  });
  return (
    <div className="space-y-6">
      <Link className="btn-secondary" href={`/mina-sidor/meddelanden?${backQuery}`}>Till inkorgen</Link>
      <article className="card space-y-4 p-5 sm:p-7">
        <header className="space-y-2">
          <p className="text-sm text-stone-600">{kind === "notification" ? "Notis" : "Meddelande"} från {item.senderName ?? getBranding().brandName}</p>
          <h1 className="break-words text-2xl font-bold text-stone-900">{item.title}</h1>
          <time dateTime={item.createdAt} className="block text-sm text-stone-600">{new Date(item.createdAt).toLocaleString("sv-SE", { timeZone: "Europe/Stockholm" })}</time>
        </header>
        <p className="whitespace-pre-wrap break-words leading-relaxed text-stone-800">{item.body}</p>
      </article>
      <InboxReadReceipt key={`${kind}-${item.id}`} itemId={item.id} kind={kind} unread={!item.readAt} />
      <p className="text-sm text-stone-600">Gäller frågan en felanmälan? <Link className="text-brand-700 underline" href="/mina-sidor/felanmalan">Öppna ärendet och skriv där</Link>. För andra frågor finns våra <Link className="text-brand-700 underline" href="/kontakt">kontaktuppgifter</Link>.</p>
    </div>
  );
}
