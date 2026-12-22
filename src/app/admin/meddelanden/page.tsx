import { canReadDeliveryHistory } from "@/lib/repositories/delivery-history";
import { trialAccess } from "@/lib/services/mail-trial";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { AdminPagination, parseAdminPage, parseAdminPageSize } from "@/components/admin/AdminPagination";
import { staffMessageHistory, staffMessagePropertyChoices } from "@/lib/repositories/staff-messages";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { canSendOperationalNotice } from "@/lib/staff-messages";
import { StaffMessageForm } from "./StaffMessageForm";

export const metadata = { title: "Admin – Meddelanden" };

export default async function AdminMessagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId || !hasPermission(user.permissions, "messages", "read")) redirect("/admin");
  const params = await searchParams;
  const canCreate = hasPermission(user.permissions, "messages", "create");
  const creating = params.vy === "ny" && canCreate;
  const pageSize = parseAdminPageSize(params.sidstorlek);
  const page = parseAdminPage(params.sida, pageSize);
  const history = creating ? { items: [], total: 0 } : await staffMessageHistory(page, pageSize);
  const properties = creating ? await staffMessagePropertyChoices() : [];
  return <div className="space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-bold">{creating ? "Nytt meddelande till en fastighet" : "Meddelanden till hyresgäster"}</h1><p className="mt-1 text-sm text-stone-600">Skicka information till dina nuvarande hyresgäster i Mina sidor och se vilka meddelanden som har markerats som lästa.</p></div>{creating ? <Link href="/admin/meddelanden" className="btn-secondary">Utskickshistorik</Link> : canCreate && <Link href="/admin/meddelanden?vy=ny" className="btn-primary">Nytt meddelande</Link>}</header>
    {canReadDeliveryHistory(user) && <Link className="btn-secondary" href="/admin/meddelanden/leveranser">Leveranshistorik för portalmejl</Link>}
    {trialAccess(user, "group") && <Link className="btn-secondary" href="/admin/meddelanden/prov">Simulera ett grupputskick</Link>}
    {creating ? <section className="card max-w-4xl p-5">{properties.length ? <StaffMessageForm key={typeof params.efter === "string" ? params.efter : "new"} properties={properties} canSendOperational={canSendOperationalNotice(user.permissions)} initialOperationId={randomUUID()} /> : <p>Det finns inga fastigheter att skicka till.</p>}</section> : <>
      <p className="text-sm text-stone-600">Historiken visar hur många inkorgar meddelandet sparats i och hur många mottagare som har ett aktivt, verifierat konto. Meddelandet markeras som läst när mottagaren öppnar det eller själv markerar det som läst. Separata e-postaviseringar kan skickas till mottagare med verifierat konto. Historiken här avser inkorgen i Mina sidor.</p>
      {!history.items.length && <div className="card space-y-3 p-6"><p>{page > 1 ? "Inga utskick finns på den här sidan." : "Inga meddelanden har skickats till en hel fastighet ännu."}</p>{page > 1 && <Link href="/admin/meddelanden" className="btn-secondary">Till första sidan</Link>}</div>}
      <ol className="space-y-4">{history.items.map(item => <li key={item.id} className="card min-w-0 space-y-3 p-5 [overflow-wrap:anywhere]"><div className="flex flex-wrap items-start justify-between gap-2"><h2 className="font-semibold">{item.subject}</h2>{item.isImportant && <span className="badge bg-amber-100 text-amber-900">Viktigt driftsmeddelande</span>}</div><p className="text-sm text-stone-600">{item.propertyName}{item.buildingName ? ` · ${item.buildingName}` : ""} · {formatViewingDateTime(item.createdAt)} · {item.actorName}</p><dl className="grid gap-3 text-sm sm:grid-cols-4"><div><dt className="font-medium">Mottagare vid utskick</dt><dd>{item.recipientCount}</dd></div><div><dt className="font-medium">Sparat i inkorg</dt><dd>{item.storedCount} meddelanden</dd></div><div><dt className="font-medium">Aktiva konton vid utskick</dt><dd>{item.reachableAtSend ?? "Uppgift saknas"}</dd></div><div><dt className="font-medium">Matchande adresser vid utskick</dt><dd>{item.emailAtSend ?? "Uppgift saknas"}</dd></div><div><dt className="font-medium">Aktiva konton nu</dt><dd>{item.reachableCount}</dd></div><div><dt className="font-medium">Läst</dt><dd>{item.readCount} meddelanden</dd></div></dl>{item.manualFollowUpCount > 0 && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Följ upp manuellt med {item.manualFollowUpCount} mottagare som inte kunnat nås via sin inkorg.</p>}<details><summary className="min-h-11 cursor-pointer py-3 font-medium text-brand-700">Visa meddelandet</summary><p className="whitespace-pre-wrap text-sm">{item.body}</p></details></li>)}</ol>
      <AdminPagination page={page} pageSize={pageSize} total={history.total} query={{ sidstorlek: String(pageSize) }} />
    </>}
  </div>;
}
