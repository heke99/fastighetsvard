import { QueryForm } from "@/components/QueryForm";
import { elapsedTimeLabel } from "@/lib/elapsed-time";
import { canCreateWorkOrderForRequest } from "@/lib/work-order-eligibility";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { redirect, notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { MaintenanceStatusBadge, WorkOrderStatusBadge } from "@/components/StatusBadges";
import { AdminPagination, parseAdminPage, parseAdminPageSize } from "@/components/admin/AdminPagination";
import { GuestLocationFields } from "@/components/admin/GuestLocationFields";
import { resolveGuestLocation } from "./guest-location-actions";
import { replyToGuestMaintenance } from "./guest-reply-actions";
import { ActionForm } from "@/components/admin/ActionForm";
import { NotesPanel } from "@/components/admin/NotesPanel";
import { createWorkOrderAction, replyToMaintenanceAction } from "../actions";
import { maintenanceTransitions } from "@/lib/state-machines";
import { maintenanceStatusLabels } from "@/lib/status-labels";
import { listMaintenanceMailStates } from "@/lib/repositories/maintenance-notifications";
import { getMaintenanceWorkspaceHistory, listMaintenancePropertyChoices, listWorkspaceNotes } from "@/lib/repositories/maintenance-workspace";
import { MaintenanceStatusForm } from "@/components/admin/MaintenanceStatusForm";
import { MaintenanceAttachments } from "@/components/admin/MaintenanceAttachments";
import { MaintenanceReadObserver } from "@/components/admin/MaintenanceReadObserver";
import { MaintenanceServiceDueForm } from "@/components/admin/MaintenanceServiceDueForm";
import { maintenanceDueFilters, maintenanceDueLabel, parseMaintenanceDueFilter } from "@/lib/maintenance-staff-state";
import { formatViewingDateTime } from "@/lib/viewing-time";
import type { MaintenanceStatus } from "@/lib/database-types";
import { workspaceRecordId } from "@/lib/work-order-workspace";
import { listAdminMaintenance, canFilterAdminPerson } from "@/lib/repositories/admin-records";

export const metadata = { title: "Admin – Felanmälningar" };

const statusActionLabels: Record<string, string> = {
  CONFIRMED: "Bekräfta",
  ASSESSING: "Starta bedömning",
  NEEDS_INFO: "Begär komplettering",
  ASSIGNED: "Tilldela",
  BOOKED: "Markera bokad",
  IN_PROGRESS: "Starta arbete",
  WAITING_TENANT: "Väntar på hyresgäst",
  WAITING_CONTRACTOR: "Väntar på entreprenör",
  WAITING_MATERIAL: "Väntar på material",
  DONE: "Markera färdig",
  QUALITY_CHECK: "Kvalitetskontroll",
  CLOSED: "Stäng ärendet",
  REJECTED: "Avvisa",
  REOPENED: "Återöppna",
};

export default async function AdminMaintenancePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId || !hasPermission(user.permissions, "maintenance", "read")) {
    redirect("/admin");
  }

  const { status: filter, sida, arende, q: rawQuery, prio, kategori, sort, fastighet, objekt, person, meddelandesida, historiksida, lage, anteckningssida, olasta, frist } = await searchParams;
  const ownsFollowUp = user.roleSlugs.includes("property-manager") && hasPermission(user.permissions, "maintenance", "update");
  if (filter === "follow_up" && !ownsFollowUp) notFound();
  const pageSize = parseAdminPageSize((await searchParams).sidstorlek);
  const unreadOnly = olasta === "1";
  const dueFilter = parseMaintenanceDueFilter(frist);
  const messagePage = parseAdminPage(meddelandesida, pageSize);
  const historyPage = parseAdminPage(historiksida, pageSize);
  const notePage = parseAdminPage(anteckningssida, pageSize);
  const recordId = (value: unknown) => workspaceRecordId(value) ? value : undefined;
  const propertyId = recordId(fastighet), unitId = recordId(objekt), personId = recordId(person);
  if ((fastighet && !propertyId) || (objekt && !unitId)) notFound();
  if (person && (!personId || !await canFilterAdminPerson(user.organizationId, personId))) notFound();
  const q = typeof rawQuery === "string" ? rawQuery.trim().slice(0, 120) : "";
  const priorities: Record<string,string> = { LOW: "Låg", NORMAL: "Normal", HIGH: "Hög", URGENT: "Akut" };
  const priority = typeof prio === "string" && Object.hasOwn(priorities, prio) ? prio : "";
  const categories = ["VVS", "El", "Kök", "Badrum", "Dörrar och lås", "Fönster", "Allmänna utrymmen", "Skadedjur", "Övrigt"];
  const category = typeof kategori === "string" && categories.includes(kategori) ? kategori : "";
  const sorting = sort === "oldest" || sort === "newest" ? sort : "urgent";
  const oldest = sorting === "oldest";
  const detailId = recordId(arende);
  if (arende && !detailId) notFound();
  const exactStatus = typeof lage === "string" && Object.hasOwn(maintenanceStatusLabels, lage) ? lage : "";
  const status = exactStatus ? "all" : filter === "follow_up" ? "follow_up" : filter === "closed" || filter === "all" ? filter : "open";
  const page = parseAdminPage(sida, pageSize);
  const { requests, suppliers, total } = await listAdminMaintenance(
    user.organizationId,
    detailId ? "all" : status,
    detailId ? 0 : (page - 1) * pageSize,
    detailId ? 1 : pageSize,
    detailId,
    detailId ? {} : { search: q, priority, category, oldest, sort: sorting, propertyId, unitId, personId, exactStatus, unreadOnly, due: dueFilter },
  );

  const { notes, total: noteTotal } = detailId && requests.length ? await listWorkspaceNotes("MAINTENANCE_REQUEST", detailId, notePage, pageSize) : { notes: [], total: 0 };

  const requestIds = detailId ? requests.map((request) => request.id) : [];
  const [thread, mailStates, propertyChoices] = await Promise.all([
    detailId && requestIds.length ? getMaintenanceWorkspaceHistory(detailId, messagePage, historyPage, pageSize, Boolean(requests[0]?.guest)) : Promise.resolve(null),
    listMaintenanceMailStates(user.organizationId, requestIds),
    detailId ? Promise.resolve([]) : listMaintenancePropertyChoices(),
  ]);
  const mailStatusLabels: Record<string, string> = {
    PENDING: "I kö", PROCESSING: "Skickas", COMPLETED: "Överlämnat till e-posttjänsten", FAILED: "Försöker igen", DEAD_LETTER: "Kunde inte skickas",
  };
  const canUpdate = hasPermission(user.permissions, "maintenance", "update");
  const canCreateWO = hasPermission(user.permissions, "workorders", "create");
  const canReadWO = hasPermission(user.permissions, "workorders", "read");
  const filters: Record<string,string> = { sidstorlek: String(pageSize), status, ...(exactStatus ? { lage: exactStatus } : {}), ...(q ? { q } : {}), ...(priority ? { prio: priority } : {}), ...(category ? { kategori: category } : {}), sort: sorting, ...(propertyId ? { fastighet: propertyId } : {}), ...(unitId ? { objekt: unitId } : {}), ...(personId ? { person: personId } : {}), ...(unreadOnly ? { olasta: "1" } : {}), ...(dueFilter !== "all" ? { frist: dueFilter } : {}) };
  const listHref = `/admin/felanmalan?${new URLSearchParams({ ...filters, sida: String(page), sidstorlek: String(pageSize) })}`;
  const detailHref = (id: string) => `/admin/felanmalan?${new URLSearchParams({ ...filters, sida: String(page), sidstorlek: String(pageSize), arende: id })}`;
  if (!detailId && page > 1 && requests.length === 0 && total > 0) redirect(`/admin/felanmalan?${new URLSearchParams(filters)}`);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold text-stone-900">{detailId ? "Ärendedetaljer" : "Felanmälningar"}</h1>{detailId && <a href={listHref} className="btn-secondary">Till ärendelistan</a>}</header>

      {!detailId && <>
      <nav aria-label="Filtrera ärenden" className="flex flex-wrap gap-2">
        {([{ value: "open", label: "Öppna" }, { value: "follow_up", label: "Begärd återöppning" }, { value: "closed", label: "Stängda och avvisade" }, { value: "all", label: "Alla" }] as const).filter(item => item.value !== "follow_up" || ownsFollowUp).map(item => (
          <a key={item.value} href={`?${new URLSearchParams({ ...filters, status: item.value, lage: "" })}`} aria-current={status === item.value ? "page" : undefined} className={status === item.value ? "btn-primary" : "btn-secondary"}>{item.label}</a>
        ))}
      </nav>
      {status === "follow_up" && <p className="text-sm text-stone-700">Förvaltaren ansvarar för dessa begäranden. Läs den boendes svar och återöppna ärendet för fortsatt handläggning. En läsmarkering tar inte bort uppgiften.</p>}
      <QueryForm className="card flex flex-wrap items-end gap-3 p-4"><input type="hidden" name="sidstorlek" value={pageSize} />
        <input type="hidden" name="status" value={status} />{propertyId && !propertyChoices.length && <input type="hidden" name="fastighet" value={propertyId} />}{unitId && <input type="hidden" name="objekt" value={unitId} />}{personId && <input type="hidden" name="person" value={personId} />}
        <div className="w-full sm:w-auto sm:flex-1"><label htmlFor="q" className="label">Sök ärende, adress eller hyresgäst</label><input id="q" name="q" type="search" maxLength={120} defaultValue={q} className="input" /></div>
        {propertyChoices.length > 0 && <div><label htmlFor="fastighet" className="label">Fastighet</label><select id="fastighet" name="fastighet" defaultValue={propertyId ?? ""} className="input"><option value="">Alla fastigheter</option>{propertyChoices.map(property => <option key={String(property.id)} value={String(property.id)}>{String(property.name)} · {String(property.address)}</option>)}</select></div>}
        <div><label htmlFor="lage" className="label">Ärendestatus</label><select id="lage" name="lage" defaultValue={exactStatus} className="input"><option value="">Alla i valt urval</option>{Object.entries(maintenanceStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        <div><label htmlFor="prio" className="label">Prioritet</label><select id="prio" name="prio" defaultValue={priority} className="input"><option value="">Alla</option>{Object.entries(priorities).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        <div><label htmlFor="kategori" className="label">Kategori</label><select id="kategori" name="kategori" defaultValue={category} className="input"><option value="">Alla</option>{categories.map(value => <option key={value}>{value}</option>)}</select></div>
        <div><label htmlFor="sort" className="label">Sortering</label><select id="sort" name="sort" defaultValue={sorting} className="input"><option value="urgent">Mest akuta först</option><option value="newest">Nyast först</option><option value="oldest">Äldst först</option></select></div>
        <div><label htmlFor="frist" className="label">Servicefrist</label><select id="frist" name="frist" defaultValue={dueFilter} className="input">{Object.entries(maintenanceDueFilters).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="olasta" value="1" defaultChecked={unreadOnly} className="h-5 w-5" />Oläst för mig</label>
        <button type="submit" className="btn-primary">Filtrera</button><a href={`?status=${status}`} className="btn-secondary">Rensa</a>
      </QueryForm>
      <p className="text-sm text-stone-600">{total} ärenden i urvalet. {sorting === "urgent" ? "Akuta ärenden visas först." : sorting === "oldest" ? "De äldsta ärendena visas först." : "De nyaste ärendena visas först."} Oläst visar anmälningar och nya svar från boende som du ännu inte har läst.</p>
      </>}

      {requests.length === 0 ? (
        <div className="card space-y-3 p-10 text-center text-stone-600"><p>{detailId ? "Ärendet kunde inte hittas." : q || priority || category || propertyId || unitId || personId || exactStatus || unreadOnly || dueFilter !== "all" ? "Inga felanmälningar matchar dina filter." : status === "open" ? "Det finns inga öppna felanmälningar." : status === "follow_up" ? "Inga begäranden om återöppning väntar." : status === "closed" ? "Det finns inga stängda eller avvisade felanmälningar." : "Inga felanmälningar har kommit in."}</p>{!detailId && <a href="/admin/felanmalan?status=all" className="btn-secondary">Visa alla ärenden</a>}</div>
      ) : (
        <ul className="space-y-4">
          {requests.map((r) => !detailId ? (
            <li key={r.id} className={`card p-4 ${r.isEmergency ? "border-l-4 border-l-red-500" : ""}`}>
              <a href={detailHref(r.id)} className="flex min-h-11 flex-wrap items-center justify-between gap-3 rounded-md">
                <div className="min-w-0"><p className="text-xs text-stone-600">#{r.requestNumber} · {elapsedTimeLabel(r.createdAt)}</p><h2 className="break-words font-semibold text-brand-800 underline">{r.title}</h2><p className="break-words text-sm text-stone-600">{r.unit?.address ?? r.property?.address ?? r.guest?.address ?? "Plats saknas"} · {r.category}</p><p className={`mt-2 text-sm ${r.serviceDueState === "overdue" ? "font-semibold text-red-800" : "text-stone-600"}`}>{maintenanceDueLabel(r.serviceDueDate, r.serviceDueState)}</p></div>
                <div className="flex flex-wrap items-center gap-2">{r.isEmergency && <span className="badge bg-red-100 text-red-800">Akut</span>}{r.followUpRequestedAt && <span className="badge bg-amber-100 text-amber-900">Återöppning begärd</span>}{r.unreadCount > 0 && <span className="badge bg-blue-100 text-blue-900">{r.unreadCount} olästa för dig</span>}<MaintenanceStatusBadge status={r.status} /><span className="text-sm font-semibold text-brand-700">Öppna →</span></div>
              </a>
            </li>
          ) : (
            <li key={r.id} id={`maintenance-case-${r.id}`} className={`card p-5 ${r.isEmergency ? "border-l-4 border-l-red-500" : ""}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <h2 className="font-semibold text-stone-900">
                    #{r.requestNumber} · {r.title}
                    {r.isEmergency && <span className="badge ml-2 bg-red-100 text-red-800">Akut</span>}
                  </h2>
                  <p className="text-sm text-stone-500">
                    {r.unit
                      ? `${r.unit.unitNumber} · ${r.unit.address}, ${r.unit.city}`
                      : r.property
                        ? `Gemensamt utrymme · ${r.property.address}, ${r.property.city}`
                        : "Plats saknas"} · {r.category}
                  </p>
                  <p className="mt-1 text-xs text-stone-500">
                    Inskickad {formatViewingDateTime(r.createdAt)} · {elapsedTimeLabel(r.createdAt)}
                    {r.person && ` · ${r.person.firstName} ${r.person.lastName}`}
                    {r.person?.email && ` · ${r.person.email}`}
                    {(r.contactPhone?.trim() || r.person?.phone) && ` · ${r.contactPhone?.trim() || r.person?.phone}`}
                  </p>
                  {r.guest && <div className="mt-3 rounded-lg border border-stone-200 p-3 text-sm"><h3 className="font-semibold">Felanmälan utan konto</h3><p>{r.guest.name} · <a className="underline text-brand-700" href={"mailto:"+r.guest.email}>{r.guest.email}</a> · <a className="underline text-brand-700" href={"tel:"+String(r.guest.phone).replace(/[^+0-9]/g,"")}>{r.guest.phone}</a></p><p>{r.guest.address}, {r.guest.city} · {r.guest.commonArea?"Gemensamt utrymme":r.guest.apartmentNumber}</p>{r.guest.needsLinking&&<p className="font-semibold text-amber-900">Behöver kopplas till rätt fastighet eller objekt.</p>}<p>Huvudnyckel: {r.guest.commonArea?"Ej tillämpligt":r.masterKeyAllowed?"Verifierat av personal":r.guest.requestedMasterKey?"Ja enligt anmälaren – tillståndet är inte verifierat. Kontakta anmälaren innan tillträde.":"Nej – boka tid."}</p></div>}
                  {r.room && <p className="mt-2 text-sm">Rum eller område · {r.room}</p>}
                  {r.discoveredAt && <p className="mt-2 text-sm">Upptäcktes {r.discoveredAt.slice(0, 10)}</p>}
                  <p data-maintenance-read={r.personId || r.guest ? "initial" : undefined} className="mt-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm text-stone-600">{r.description}</p>
                  <p className="mt-2 text-sm text-stone-600">Senast uppdaterad {formatViewingDateTime(r.updatedAt)}</p>
                  <p className="mt-2 text-sm text-stone-700">
                    Huvudnyckel: {(r.guest ? r.guest.commonArea : !r.unitId) ? "Ej tillämpligt" : r.guest ? (r.masterKeyAllowed ? "Verifierad" : "Ej verifierad – se anmälarens val ovan") : r.masterKeyAllowed ? "OK" : "Nej"} · Husdjur: {!r.unitId ? "Ej tillämpligt" : r.petsInHome ? "Ja" : "Nej"}
                    {r.preferredTime && ` · Önskad tid: ${r.preferredTime}`}
                  </p>
                  {mailStates.filter((mail) => mail.aggregateId === r.id).map((mail) => (
                    <p key={mail.eventType} className="mt-1 text-xs text-stone-500">
                      {mail.eventType === "maintenance.mail.receipt" ? "Kvittens via e-post" : "Intern e-postavisering"} · {mailStatusLabels[mail.status] ?? "Okänd status"}
                    </p>
                  ))}
                  {r.person?.protectedIdentity ? <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Bilagor och kontaktuppgifter för skyddad person visas inte i denna vy.</p> : <MaintenanceAttachments attachments={r.attachments} />}
                  {r.workOrders.length > 0 && <section className="mt-4 space-y-2" aria-label="Kopplade arbetsorder"><h3 className="font-semibold">Arbetsorder</h3><ul className="space-y-2">{r.workOrders.map(wo => <li key={wo.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-stone-200 p-3">{canReadWO ? <Link href={`/admin/arbetsorder?order=${encodeURIComponent(wo.id)}`} className="inline-flex min-h-11 items-center font-medium text-brand-700 underline">Arbetsorder #{wo.orderNumber}</Link> : <span>Arbetsorder #{wo.orderNumber}</span>}<WorkOrderStatusBadge status={wo.status} />{wo.scheduledAt && <span className="text-sm text-stone-600">Bokad {formatViewingDateTime(wo.scheduledAt)}</span>}{wo.supplierId && <span className="text-sm text-stone-600">{suppliers.find(supplier => supplier.id === wo.supplierId)?.name ?? "Entreprenör tilldelad"}</span>}</li>)}</ul></section>}
                </div>
                <MaintenanceStatusBadge status={r.status} />
              </div>

              <div className="mt-4"><MaintenanceReadObserver key={`${r.id}:${r.initialSnapshot}:${thread?.messages.filter(reply => reply.isResidentReply).map(reply => reply.id).join(",") ?? ""}`} requestId={r.id} initialSnapshot={r.personId || r.guest ? r.initialSnapshot : null} commentIds={thread?.messages.filter(reply => reply.isResidentReply).map(reply => reply.id) ?? []} /></div>

              {r.guest && canUpdate && !r.workOrders.length && !["CLOSED", "REJECTED"].includes(r.status) && <section className="mt-5 space-y-3 border-t border-stone-200 pt-4"><h3 className="font-semibold">Koppla eller verifiera gästärendet</h3><ActionForm action={resolveGuestLocation} submitLabel="Spara koppling"><input type="hidden" name="requestId" value={r.id}/><input type="hidden" name="expectedUpdatedAt" value={r.updatedAt}/><GuestLocationFields requestId={r.id} guestAddress={r.guest.address} guestCity={r.guest.city} initialProperty={r.propertyId ? { id: r.propertyId, label: [r.property?.name, r.property?.address, r.property?.city].filter(Boolean).join(" · ") || "Tidigare vald fastighet" } : null} initialUnit={r.unitId ? { id: r.unitId, label: [r.unit?.address, r.unit?.city, r.unit?.apartmentNumber || r.unit?.unitNumber].filter(Boolean).join(" · ") || "Tidigare valt objekt" } : null} commonArea={Boolean(r.guest.commonArea)} requestedKey={Boolean(r.guest.requestedMasterKey)} verifiedKey={Boolean(r.masterKeyAllowed)}/></ActionForm></section>}
              <section className="mt-5 space-y-3 border-t border-stone-200 pt-4" aria-labelledby={`due-heading-${r.id}`}><h3 id={`due-heading-${r.id}`} className="font-semibold">Servicefrist</h3>{canUpdate ? <MaintenanceServiceDueForm requestId={r.id} dueDate={r.serviceDueDate ?? null} dueState={r.serviceDueState} version={r.serviceDueVersion ?? 0} closed={r.status === "CLOSED" || r.status === "REJECTED"} /> : <p className={`text-sm ${r.serviceDueState === "overdue" ? "font-semibold text-red-800" : "text-stone-700"}`}>{maintenanceDueLabel(r.serviceDueDate, r.serviceDueState)}</p>}</section>

              {r.followUpRequestedAt && <p className="mt-4 rounded-lg bg-amber-50 p-3">Den boende begärde återöppning {formatViewingDateTime(r.followUpRequestedAt)}. Förvaltaren ansvarar för att återöppna ärendet.</p>}
              {canUpdate && (!r.followUpRequestedAt || ownsFollowUp) && <section className="mt-5 space-y-3 border-t border-stone-200 pt-4" aria-labelledby={`next-heading-${r.id}`}><h3 id={`next-heading-${r.id}`} className="font-semibold">Hantera ärendet</h3><MaintenanceStatusForm key={`${r.id}:${r.status}`} id={r.id} status={r.status} options={(maintenanceTransitions[r.status] ?? []).map(next => ({ value: next, label: statusActionLabels[next] ?? next }))} /></section>}

              <details className="mt-3" open>
                <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-brand-700">
                  {r.guest ? "Ärendemeddelanden" : "Meddelanden till hyresgästen"} ({thread?.messageTotal ?? 0})
                </summary>
                <ul className="mt-3 space-y-2">
                  {thread?.messages.map((reply) => (
                    <li key={reply.id} className="rounded bg-stone-50 p-3 text-sm">
                      <p className="font-semibold">{reply.authorName} · {formatViewingDateTime(reply.createdAt)}</p>
                      <p data-maintenance-read={reply.isResidentReply ? reply.id : undefined} className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{reply.body}</p>
                      {reply.emailStatus && <p className="mt-1 text-xs text-stone-600">E-post · {mailStatusLabels[reply.emailStatus] ?? "Okänd status"}</p>}
                    </li>
                  ))}
                </ul>
                <AdminPagination documentNavigation pageSize={pageSize} page={messagePage} total={thread?.messageTotal ?? 0} parameter="meddelandesida" query={{ ...filters, sida: String(page), sidstorlek: String(pageSize), arende: r.id, historiksida: String(historyPage), anteckningssida: String(notePage) }} />
                {r.guest && <p className="text-sm text-stone-600">Svaret skickas till kontaktadressen i felanmälan. Spara interna uppgifter under Interna anteckningar.</p>}
                {canUpdate && !["CLOSED", "REJECTED"].includes(r.status) && (
                  <ActionForm action={r.guest ? replyToGuestMaintenance : replyToMaintenanceAction} initialOperationId={randomUUID()} submitLabel={r.guest ? "Köa svar via e-post" : "Skicka svar"} className="mt-3 space-y-2">
                    <input type="hidden" name="requestId" value={r.id} />
                    <label htmlFor={`reply-${r.id}`} className="label">{r.guest ? "Svar till anmälaren" : "Skriv ett meddelande som hyresgästen ser"}</label>
                    <textarea id={`reply-${r.id}`} name="body" maxLength={4000} required rows={3} className="input" />
                  </ActionForm>
                )}
              </details>

              <details className="mt-3">
                <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-brand-700">
                  Interna anteckningar ({noteTotal})
                </summary>
                <div className="mt-3">
                  <p className="mb-3 text-sm text-stone-600">Syns bara för behörig personal. Hyresgästen och entreprenören ser inte dessa anteckningar.</p>
                  <NotesPanel
                    entityType="MAINTENANCE_REQUEST"
                    entityId={r.id}
                    notes={notes}
                    canWrite={canUpdate}
                  />
                  <AdminPagination documentNavigation pageSize={pageSize} page={notePage} total={noteTotal} parameter="anteckningssida" query={{ ...filters, sida: String(page), sidstorlek: String(pageSize), arende: r.id, meddelandesida: String(messagePage), historiksida: String(historyPage) }} />
                </div>
              </details>

              <details className="mt-3"><summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-brand-700">Statushistorik ({thread?.historyTotal ?? 0})</summary><ol className="mt-3 space-y-3">{thread?.history.map(event => <li key={event.id} className="border-l-2 border-brand-200 pl-4 text-sm"><p className="mb-1 text-stone-600">{formatViewingDateTime(event.createdAt)}</p><MaintenanceStatusBadge status={event.toStatus} />{event.comment && <p className="mt-2 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{event.comment}</p>}</li>)}</ol><AdminPagination documentNavigation pageSize={pageSize} page={historyPage} total={thread?.historyTotal ?? 0} parameter="historiksida" query={{ ...filters, sida: String(page), sidstorlek: String(pageSize), arende: r.id, meddelandesida: String(messagePage), anteckningssida: String(notePage) }} /></details>

              {canCreateWO && !r.guest?.needsLinking && canCreateWorkOrderForRequest(r.status, r.workOrders) && (
                <details className="mt-3">
                  <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-brand-700">
                    Skapa arbetsorder
                  </summary>
                  <div className="mt-3">
                    <ActionForm action={createWorkOrderAction} submitLabel="Skapa arbetsorder" initialOperationId={randomUUID()}>
                      <input type="hidden" name="requestId" value={r.id} />
                      <input type="hidden" name="title" value={`Felanmälan #${r.requestNumber}: ${r.title}`} />
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label htmlFor={`desc-${r.id}`} className="label">Arbetsbeskrivning</label>
                          <textarea id={`desc-${r.id}`} name="description" rows={2} required defaultValue={r.description} className="input" />
                        </div>
                        <div>
                          <label htmlFor={`supplier-${r.id}`} className="label">Entreprenör</label>
                          <select id={`supplier-${r.id}`} name="supplierId" className="input">
                            <option value="">Ingen (intern)</option>
                            {suppliers.map((s) => (
                              <option key={s.id} value={s.id}>{s.name}{s.specialty ? ` (${s.specialty})` : ""}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label htmlFor={`prio-${r.id}`} className="label">Prioritet</label>
                          <select id={`prio-${r.id}`} name="priority" defaultValue={r.priority} className="input">
                            <option value="LOW">Låg</option>
                            <option value="NORMAL">Normal</option>
                            <option value="HIGH">Hög</option>
                            <option value="URGENT">Akut</option>
                          </select>
                        </div>
                        <div><label htmlFor={`scheduled-${r.id}`} className="label">Bokad tid (svensk tid, valfritt)</label><input id={`scheduled-${r.id}`} name="scheduledAt" type="datetime-local" className="input" /><p className="mt-1 text-sm text-stone-600">Fyll i när en tid är överenskommen med hyresgästen.</p></div>
                        <div>
                          <label htmlFor={`access-${r.id}`} className="label">Tillträdesinformation</label>
                          <input
                            id={`access-${r.id}`}
                            name="accessInfo"
                            className="input"
                            defaultValue={!r.unitId ? "Gemensamt utrymme." : r.masterKeyAllowed ? "Huvudnyckel tillåten." : "Kontakta hyresgäst för tillträde."}
                          />
                        </div>
                      </div>
                    </ActionForm>
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      {!detailId && <AdminPagination documentNavigation pageSize={pageSize} page={page} total={total} query={filters} />}
    </div>
  );
}
