import Link from "next/link";
import { redirect } from "next/navigation";
import { getBranding } from "@/lib/branding";
import { getCurrentUser } from "@/lib/auth";
import {
  listMyMessagesAndNotifications,
  MESSAGE_PAGE_SIZE,
} from "@/lib/repositories/portal-records";

import { InboxReadReceipt } from "./InboxReadReceipt";

export const metadata = { title: "Meddelanden" };

function pageNumber(value?: string) {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 && page <= 100_000 ? page : 1;
}

export default async function MessagesPage({ searchParams }: {
  searchParams: Promise<{ meddelanden?: string; notiser?: string }>;
}) {
  const brand = getBranding();
  const user = await getCurrentUser();
  if (!user?.personId) redirect("/logga-in");

  const params = await searchParams;
  const messagePage = pageNumber(params.meddelanden);
  const notificationPage = pageNumber(params.notiser);
  const { messages, notifications, hasOlderMessages, hasOlderNotifications } =
    await listMyMessagesAndNotifications(
      user.personId, (messagePage - 1) * MESSAGE_PAGE_SIZE, (notificationPage - 1) * MESSAGE_PAGE_SIZE
    );

  const pageLink = (messages: number, notifications: number) =>
    `?meddelanden=${messages}&notiser=${notifications}`;

  return (
    <div className="space-y-6">
      <InboxReadReceipt
        messageIds={messages.filter((message) => !message.readAt).map((message) => message.id)}
        notificationIds={notifications.filter((notification) => !notification.readAt).map((notification) => notification.id)}
      />
      <header>
        <h1 className="text-2xl font-bold text-stone-900">Meddelanden</h1>
        <p className="mt-1 text-stone-500">Meddelanden och notiser från {brand.brandName}.</p>
      </header>

      {messages.length === 0 && notifications.length === 0 ? (
        <div className="card p-10 text-center text-stone-500">Du har inga meddelanden.</div>
      ) : (
        <>
          {messages.length > 0 && (
            <section aria-labelledby="meddelanden" className="card divide-y divide-stone-100">
              <h2 id="meddelanden" className="px-5 pt-4 font-semibold text-stone-900">Meddelanden</h2>
              {messages.map((m) => (
                <article key={m.id} className="p-5">
                  <header className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="min-w-0 break-words font-semibold text-stone-900">{m.subject}</h3>
                    <time dateTime={String(m.createdAt)} className="text-xs text-stone-400">
                      {new Date(m.createdAt).toLocaleString("sv-SE")}
                    </time>
                  </header>
                  <p className="text-sm text-stone-500">
                    Från: {m.sender ? `${m.sender.firstName} ${m.sender.lastName}` : brand.brandName}
                  </p>
                  <p className="mt-2 whitespace-pre-line break-words text-sm text-stone-700">{m.body}</p>
                </article>
              ))}
            </section>
          )}
          {notifications.length > 0 && (
            <section aria-labelledby="notiser" className="card divide-y divide-stone-100">
              <h2 id="notiser" className="px-5 pt-4 font-semibold text-stone-900">Notiser</h2>
              {notifications.map((n) => (
                <div key={n.id} className="flex flex-wrap items-start justify-between gap-3 p-5">
                  <div className="min-w-0 flex-1 break-words">
                    <p className="font-medium text-stone-900">{n.title}</p>
                    <p className="mt-0.5 text-sm text-stone-600">{n.body}</p>
                  </div>
                  <time dateTime={String(n.createdAt)} className="shrink-0 text-xs text-stone-400">
                    {new Date(n.createdAt).toLocaleDateString("sv-SE")}
                  </time>
                </div>
              ))}
            </section>
          )}
        </>
      )}
      <nav aria-label="Bläddra bland meddelanden och notiser" className="flex flex-wrap gap-2">
        {messagePage > 1 && <Link prefetch={false} className="btn-secondary" href={pageLink(messagePage - 1, notificationPage)}>Nyare meddelanden</Link>}
        {hasOlderMessages && <Link prefetch={false} className="btn-secondary" href={pageLink(messagePage + 1, notificationPage)}>Äldre meddelanden</Link>}
        {notificationPage > 1 && <Link prefetch={false} className="btn-secondary" href={pageLink(messagePage, notificationPage - 1)}>Nyare notiser</Link>}
        {hasOlderNotifications && <Link prefetch={false} className="btn-secondary" href={pageLink(messagePage, notificationPage + 1)}>Äldre notiser</Link>}
      </nav>
    </div>
  );
}
