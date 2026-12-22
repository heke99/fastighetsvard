import { randomUUID } from "node:crypto";
import { ReviewedDraftForm } from "@/components/admin/ReviewedDraftForm";
import { formatStockholmDateTimeInput } from "@/lib/stockholm-time";
import { changeViewingScheduleAction } from "../annonser/viewing-actions";
import { QueryForm } from "@/components/QueryForm";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission, propertyScopeForPermission, propertyScopeIncludes } from "@/lib/permissions";
import { AdminPagination, parseAdminPage, parseAdminPageSize } from "@/components/admin/AdminPagination";
import { ATTENDEE_STATUS_LABELS, VIEWING_KIND_LABELS, listAdminViewingAttendees, listAdminViewings } from "@/lib/repositories/admin-viewings";
import { formatViewingDateTime } from "@/lib/viewing-time";

export const metadata = { title: "Admin – Visningar och deltagare" };
const identifier = (value: string | string[] | undefined) => typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value) ? value : undefined;

export default async function AdminViewingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId || !hasPermission(user.permissions, "viewings", "read")) redirect("/admin");
  const query = await searchParams;
  const listingId = identifier(query.annons);
  const viewingId = identifier(query.visning);
  if ((query.annons && !listingId) || (query.visning && !viewingId)) notFound();
  const period = query.period === "past" || query.period === "all" ? query.period : "upcoming";
  const status = typeof query.status === "string" && Object.hasOwn(ATTENDEE_STATUS_LABELS, query.status) ? query.status : undefined;
  const pageSize = parseAdminPageSize(query.sidstorlek);
  const page = parseAdminPage(query.sida, pageSize);
  const attendeePage = parseAdminPage(query.deltagarsida, pageSize);
  const result = await listAdminViewings({ page, pageSize, listingId, viewingId, period });
  if (viewingId && !result.items[0]) notFound();
  const selected = viewingId ? result.items[0] : undefined;
  const attendees = selected ? await listAdminViewingAttendees(selected, { page: attendeePage, pageSize, status }) : null;
  const filters = { period, ...(listingId ? { annons: listingId } : {}) };
  const canHandleOffers = (["applications", "offers"] as const).every(resource => {
    const scope = propertyScopeForPermission(user, resource, resource === "applications" ? "read" : "create");
    return propertyScopeIncludes(scope, selected?.listing.unit.propertyId);
  });
  const backQuery = new URLSearchParams({ ...filters, sida: String(page), sidstorlek: String(pageSize) });
  return <div className="space-y-6">
    <header className="space-y-2"><h1 className="text-2xl font-bold text-stone-900">Visningar och deltagare</h1><p className="text-sm text-stone-600">Visningstider, bokade platser och deltagarstatus samlade per annons.</p></header>
    {user.roleSlugs?.includes("sales-manager") && !canHandleOffers && (
      <aside className="card space-y-1 p-4" aria-label="Överlämning">
        <h2 className="font-semibold">Lämna över till en uthyrare</h2>
        <p>Uthyraren granskar ansökan och skickar hyreserbjudandet. Dela länken till visningens deltagarlista med ansvarig uthyrare i er interna kanal.</p>
      </aside>
    )}
    {selected ? <Link href={`/admin/visningar?${backQuery}`} className="btn-secondary">Till visningarna</Link> : <form action="/admin/visningar" method="get" key={new URLSearchParams(filters).toString()} autoComplete="off" className="flex flex-wrap items-end gap-3"><input type="hidden" name="sidstorlek" value={pageSize} />{listingId && <input type="hidden" name="annons" value={listingId} />}<label className="block"><span className="label">Period</span><select name="period" className="input" defaultValue={period}><option value="upcoming">Kommande och pågående</option><option value="past">Tidigare</option><option value="all">Alla tider</option></select></label><button type="submit" className="btn-secondary">Visa visningar</button>{listingId && <a href="/admin/visningar" className="btn-secondary">Visa alla annonser</a>}</form>}
    {!result.items.length && <div className="card space-y-3 p-6"><p>Inga visningar i det här urvalet.</p><a href={`/admin/visningar?${new URLSearchParams({ ...(listingId ? { annons: listingId } : {}), period: "all" })}`} className="btn-secondary">Visa alla tider</a></div>}
    <ul className="space-y-4">{result.items.map(viewing => <li key={viewing.id} className="card min-w-0 space-y-3 p-5 [overflow-wrap:anywhere]"><div className="flex flex-wrap justify-between gap-3"><h2 className="font-semibold">{viewing.listing.title}</h2>
      <div className="flex flex-wrap gap-2">
        <span className="badge bg-brand-50 text-brand-800">{VIEWING_KIND_LABELS[viewing.kind] ?? "Visning"}</span>
        {!selected && viewing.cancelledAt && <span className="badge bg-amber-50 text-amber-900">Inställd</span>}
      </div>
    </div><p>{viewing.listing.unit.unitNumber} · {viewing.listing.unit.address}, {viewing.listing.unit.city}</p><dl className="grid gap-3 text-sm sm:grid-cols-2"><div><dt className="font-medium">Start</dt><dd>{formatViewingDateTime(viewing.startsAt)}</dd></div><div><dt className="font-medium">Slut</dt><dd>{formatViewingDateTime(viewing.endsAt)}</dd></div><div><dt className="font-medium">Bokade platser</dt><dd>{viewing.bookedCount}{viewing.maxAttendees !== null ? ` av ${viewing.maxAttendees}` : " · ingen fast platsgräns"}</dd></div><div><dt className="font-medium">Mötesplats</dt><dd>{viewing.location || "Inte angiven"}</dd></div></dl><div className="flex flex-wrap gap-3">{!selected && <Link href={`/admin/visningar?${new URLSearchParams({ ...filters, sida: String(page), sidstorlek: String(pageSize), visning: viewing.id })}`} className="btn-primary">Visa deltagare</Link>}{viewing.canOpenListing && <Link href={`/admin/annonser/${viewing.listingId}`} className="btn-secondary">{viewing.canManageListing ? "Hantera annons och visningstider" : "Öppna annons"}</Link>}</div></li>)}</ul>
    {selected?.cancelledAt && <p role="status" className="card p-4">Visningen ställdes in {formatViewingDateTime(selected.cancelledAt)}.</p>}
    {selected?.canManageListing && !selected.cancelledAt && new Date(selected.startsAt.endsWith("Z") ? selected.startsAt : `${selected.startsAt}Z`).getTime() > Date.now() &&
      <section className="card space-y-3 p-5" aria-label="Hantera visning">
        {(["reschedule", "cancel"] as const).map(operation => {
          const label = operation === "reschedule" ? "Boka om visningen" : "Ställ in visningen";
          return <details key={operation}>
            <summary className="min-h-11 cursor-pointer py-3 font-medium text-brand-700">{label}</summary>
            <ReviewedDraftForm key={selected.id} revision={selected.scheduleVersion}
              current={[formatStockholmDateTimeInput(selected.startsAt), formatStockholmDateTimeInput(selected.endsAt), selected.location].filter(Boolean).join(" · ")}
              action={changeViewingScheduleAction} submitLabel={label} className="space-y-3">
              <input type="hidden" name="viewingId" value={selected.id} />
              <input type="hidden" name="listingId" value={selected.listingId} />
              <input type="hidden" name="expectedVersion" value={selected.scheduleVersion} />
              <input type="hidden" name="operationId" value={randomUUID()} />
              <input type="hidden" name="operation" value={operation} />
              {operation === "reschedule" && <div className="grid gap-3 sm:grid-cols-2">
                <label><span className="label">Ny starttid</span><input type="datetime-local" name="startsAt" className="input" required defaultValue={formatStockholmDateTimeInput(selected.startsAt) ?? ""} /></label>
                <label><span className="label">Ny sluttid</span><input type="datetime-local" name="endsAt" className="input" required defaultValue={formatStockholmDateTimeInput(selected.endsAt) ?? ""} /></label>
                <label><span className="label">Mötesplats</span><input name="location" className="input" maxLength={200} defaultValue={selected.location ?? ""} /></label>
              </div>}
              <label><span className="label">Orsak</span><textarea name="reason" className="input" required maxLength={500} rows={2} /></label>
              <p className="text-sm text-stone-600">{operation === "reschedule" ? "Bokningar och köplatser följer med till den nya tiden. Deltagarna får en avisering." : "Alla bokningar och köplatser avslutas och deltagarna får en avisering."}</p>
            </ReviewedDraftForm>
          </details>;
        })}
      </section>}
    {selected && attendees && <section className="space-y-4" aria-label="Visningens deltagare"><h2 className="text-xl font-semibold">Deltagare</h2><QueryForm className="flex flex-wrap items-end gap-3">{Object.entries({ ...filters, sida: String(page), sidstorlek: String(pageSize), visning: selected.id }).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}<label><span className="label">Bokningsstatus</span><select name="status" className="input" defaultValue={status ?? ""}><option value="">Alla statusar</option>{Object.entries(ATTENDEE_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><button type="submit" className="btn-secondary">Visa deltagare</button></QueryForm>{attendees.items.length ? <ul className="grid gap-3 sm:grid-cols-2">{attendees.items.map(attendee => <li key={attendee.id} className="card min-w-0 space-y-2 p-4 [overflow-wrap:anywhere]"><div className="flex flex-wrap items-start justify-between gap-2"><h3 className="font-semibold">{attendee.name}</h3><span className="badge bg-stone-100 text-stone-700">{ATTENDEE_STATUS_LABELS[attendee.status] ?? "Bokning"}</span></div>{attendee.email && <p><a href={`mailto:${attendee.email}`} className="inline-flex min-h-11 items-center text-brand-700 underline">{attendee.email}</a></p>}{attendee.phone && <p><a href={`tel:${attendee.phone}`} className="inline-flex min-h-11 items-center text-brand-700 underline">{attendee.phone}</a></p>}<p className="text-sm text-stone-600">Bokning registrerad {formatViewingDateTime(attendee.createdAt)}</p><div className="flex flex-wrap gap-2">{attendee.applicationId && <Link href={`/admin/ansokningar/${attendee.applicationId}?${new URLSearchParams({ ...filters, visning: selected.id, sida: String(page), sidstorlek: String(pageSize), deltagarsida: String(attendeePage), ...(status ? {status} : {}) })}`} className="btn-secondary">Öppna ansökan</Link>}{attendee.personId && <Link href={`/admin/hyresgaster/${attendee.personId}`} className="btn-secondary">Öppna personkort</Link>}</div></li>)}</ul> : <p className="card p-5">Inga deltagare i det här urvalet.</p>}<AdminPagination page={attendeePage} pageSize={pageSize} total={attendees.total} parameter="deltagarsida" query={{ ...filters, sida: String(page), visning: selected.id, ...(status ? { status } : {}) }} /></section>}
    {!selected && <AdminPagination page={page} pageSize={pageSize} total={result.total} query={filters} />}
  </div>;
}
