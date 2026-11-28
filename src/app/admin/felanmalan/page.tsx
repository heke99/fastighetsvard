import Link from "next/link";
import { randomUUID } from "node:crypto";
import { redirect, notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { MaintenanceStatusBadge } from "@/components/StatusBadges";
import { ADMIN_PAGE_SIZE, AdminPagination, parseAdminPage } from "@/components/admin/AdminPagination";
import { ActionForm } from "@/components/admin/ActionForm";
import { NotesPanel } from "@/components/admin/NotesPanel";
import { changeMaintenanceStatusAction, createWorkOrderAction, replyToMaintenanceAction } from "../actions";
import { maintenanceTransitions } from "@/lib/state-machines";
import { listMaintenanceMailStates } from "@/lib/repositories/maintenance-notifications";
import { listSharedMaintenanceReplies } from "@/lib/repositories/maintenance-comments";
import { listAdminMaintenance, canFilterAdminPerson } from "@/lib/repositories/admin-records";
import { listNotesForEntities } from "@/lib/repositories/notes";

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

export default async function AdminMaintenancePage({ searchParams }: { searchParams: Promise<{ status?: string | string[]; sida?: string | string[]; arende?: string | string[]; q?: string | string[]; prio?: string | string[]; kategori?: string | string[]; sort?: string | string[]; fastighet?: string | string[]; objekt?: string | string[]; person?: string | string[] }> }) {
  const user = await getCurrentUser();
  if (!user?.organizationId || !hasPermission(user.permissions, "maintenance", "read")) {
    redirect("/admin");
  }

  const { status: filter, sida, arende, q: rawQuery, prio, kategori, sort, fastighet, objekt, person } = await searchParams;
  const uuid = (value: unknown) => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ? value : undefined;
  const propertyId = uuid(fastighet), unitId = uuid(objekt), personId = uuid(person);
  if (person && (!personId || !await canFilterAdminPerson(user.organizationId, personId))) notFound();
  const q = typeof rawQuery === "string" ? rawQuery.trim().slice(0, 120) : "";
  const priorities: Record<string,string> = { LOW: "Låg", NORMAL: "Normal", HIGH: "Hög", URGENT: "Akut" };
  const priority = typeof prio === "string" && Object.hasOwn(priorities, prio) ? prio : "";
  const categories = ["VVS", "El", "Kök", "Badrum", "Dörrar och lås", "Fönster", "Allmänna utrymmen", "Skadedjur", "Övrigt"];
  const category = typeof kategori === "string" && categories.includes(kategori) ? kategori : "";
  const oldest = sort === "oldest";
  const detailId = typeof arende === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(arende) ? arende : undefined;
  if (arende && !detailId) redirect("/admin/felanmalan");
  const status = filter === "closed" || filter === "all" ? filter : "open";
  const page = parseAdminPage(sida);
  const { requests, suppliers, total } = await listAdminMaintenance(
    user.organizationId,
    detailId ? "all" : status,
    detailId ? 0 : (page - 1) * ADMIN_PAGE_SIZE,
    detailId ? 1 : ADMIN_PAGE_SIZE,
    detailId,
    detailId ? {} : { search: q, priority, category, oldest, propertyId, unitId, personId },
  );

  const notesByRequest = await listNotesForEntities({
    organizationId: user.organizationId,
    entityType: "MAINTENANCE_REQUEST",
    entityIds: detailId ? requests.map((request) => request.id) : [],
  });

  const requestIds = detailId ? requests.map((request) => request.id) : [];
  const [replies, mailStates] = await Promise.all([
    listSharedMaintenanceReplies(requestIds),
    listMaintenanceMailStates(user.organizationId, requestIds),
  ]);
  const mailStatusLabels: Record<string, string> = {
    PENDING: "I kö", PROCESSING: "Skickas", COMPLETED: "Skickat", FAILED: "Försöker igen", DEAD_LETTER: "Kunde inte skickas",
  };
  const repliesByRequest = new Map<string, typeof replies>();
  for (const reply of replies) {
    const thread = repliesByRequest.get(reply.requestId) ?? [];
    thread.push(reply);
    repliesByRequest.set(reply.requestId, thread);
  }

  const canUpdate = hasPermission(user.permissions, "maintenance", "update");
  const canCreateWO = hasPermission(user.permissions, "workorders", "create");
  const filters: Record<string,string> = { status, ...(q ? { q } : {}), ...(priority ? { prio: priority } : {}), ...(category ? { kategori: category } : {}), ...(oldest ? { sort: "oldest" } : {}), ...(propertyId ? { fastighet: propertyId } : {}), ...(unitId ? { objekt: unitId } : {}), ...(personId ? { person: personId } : {}) };
  const listHref = `/admin/felanmalan?${new URLSearchParams({ ...filters, sida: String(page) })}`;
  const detailHref = (id: string) => `/admin/felanmalan?${new URLSearchParams({ ...filters, sida: String(page), arende: id })}`;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold text-stone-900">{detailId ? "Ärendedetaljer" : "Felanmälningar"}</h1>{detailId && <Link href={listHref} className="btn-secondary">Till ärendelistan</Link>}</header>

      {!detailId && <>
      <nav aria-label="Filtrera ärenden" className="flex flex-wrap gap-2">
        {([{ value: "open", label: "Öppna" }, { value: "closed", label: "Stängda och avvisade" }, { value: "all", label: "Alla" }] as const).map(item => (
          <Link key={item.value} href={`?${new URLSearchParams({ ...filters, status: item.value })}`} aria-current={status === item.value ? "page" : undefined} className={status === item.value ? "btn-primary" : "btn-secondary"}>{item.label}</Link>
        ))}
      </nav>
      <form method="GET" className="card flex flex-wrap items-end gap-3 p-4">
        <input type="hidden" name="status" value={status} />{propertyId && <input type="hidden" name="fastighet" value={propertyId} />}{unitId && <input type="hidden" name="objekt" value={unitId} />}{personId && <input type="hidden" name="person" value={personId} />}
        <div className="w-full sm:w-auto sm:flex-1"><label htmlFor="q" className="label">Sök ärenderubrik</label><input id="q" name="q" type="search" maxLength={120} defaultValue={q} className="input" /></div>
        <div><label htmlFor="prio" className="label">Prioritet</label><select id="prio" name="prio" defaultValue={priority} className="input"><option value="">Alla</option>{Object.entries(priorities).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        <div><label htmlFor="kategori" className="label">Kategori</label><select id="kategori" name="kategori" defaultValue={category} className="input"><option value="">Alla</option>{categories.map(value => <option key={value}>{value}</option>)}</select></div>
        <div><label htmlFor="sort" className="label">Sortering</label><select id="sort" name="sort" defaultValue={oldest ? "oldest" : "newest"} className="input"><option value="newest">Nyast</option><option value="oldest">Äldst</option></select></div>
        <button type="submit" className="btn-primary">Filtrera</button><Link href={`?status=${status}`} className="btn-secondary">Rensa</Link>
      </form>
      <p className="text-sm text-stone-600">{total} ärenden i urvalet. Akuta ärenden visas först.</p>
      </>}

      {requests.length === 0 ? (
        <div className="card p-10 text-center text-stone-500">{detailId ? "Ärendet kunde inte hittas." : "Inga felanmälningar i det här urvalet."}</div>
      ) : (
        <ul className="space-y-4">
          {requests.map((r) => !detailId ? (
            <li key={r.id} className={`card p-4 ${r.isEmergency ? "border-l-4 border-l-red-500" : ""}`}>
              <Link href={detailHref(r.id)} className="flex min-h-11 flex-wrap items-center justify-between gap-3 rounded-md">
                <div className="min-w-0"><p className="text-xs text-stone-600">#{r.requestNumber} · {new Date(r.createdAt).toLocaleDateString("sv-SE")}</p><h2 className="break-words font-semibold text-brand-800 underline">{r.title}</h2><p className="break-words text-sm text-stone-600">{r.unit?.address ?? r.property?.address ?? "Plats saknas"} · {r.category}</p></div>
                <div className="flex flex-wrap items-center gap-2">{r.isEmergency && <span className="badge bg-red-100 text-red-800">Akut</span>}<MaintenanceStatusBadge status={r.status} /><span className="text-sm font-semibold text-brand-700">Öppna →</span></div>
              </Link>
            </li>
          ) : (
            <li key={r.id} className={`card p-5 ${r.isEmergency ? "border-l-4 border-l-red-500" : ""}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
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
                    Inskickad {new Date(r.createdAt).toLocaleString("sv-SE")}
                    {r.person && ` · ${r.person.firstName} ${r.person.lastName}`}
                    {r.person?.email && ` · ${r.person.email}`}
                    {(r.contactPhone?.trim() || r.person?.phone) && ` · ${r.contactPhone?.trim() || r.person?.phone}`}
                  </p>
                  <p className="mt-1 text-sm text-stone-600">{r.description}</p>
                  <p className="mt-2 text-sm text-stone-700">
                    Huvudnyckel: {r.masterKeyAllowed ? "OK" : "Nej"} · Husdjur: {r.petsInHome ? "Ja" : "Nej"}
                    {r.preferredTime && ` · Önskad tid: ${r.preferredTime}`}
                  </p>
                  {mailStates.filter((mail) => mail.aggregateId === r.id).map((mail) => (
                    <p key={mail.eventType} className="mt-1 text-xs text-stone-500">
                      {mail.eventType === "maintenance.mail.receipt" ? "Kvittens via e-post" : "Intern e-postavisering"} · {mailStatusLabels[mail.status] ?? "Okänd status"}
                    </p>
                  ))}
                  {r.attachments.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2 text-xs">
                      <span className="font-semibold text-stone-600">Bilagor:</span>
                      {r.attachments.map(attachment => <a key={attachment.id} href={`/admin/felanmalan/bilaga/${encodeURIComponent(attachment.id)}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center break-all font-medium text-brand-700 underline">{attachment.fileName}</a>)}
                    </div>
                  )}
                  {r.workOrders.length > 0 && (
                    <p className="mt-1 text-xs text-stone-500">
                      Arbetsorder: {r.workOrders.map((wo) => `#${wo.orderNumber} (${wo.status})`).join(", ")}
                    </p>
                  )}
                </div>
                <MaintenanceStatusBadge status={r.status} />
              </div>

              {canUpdate && (
                <div className="mt-3 flex flex-wrap gap-1.5 border-t border-stone-100 pt-3">
                  {(maintenanceTransitions[r.status] ?? []).map((next) => (
                    <form key={next} action={changeMaintenanceStatusAction}>
                      <input type="hidden" name="requestId" value={r.id} />
                      <input type="hidden" name="toStatus" value={next} />
                      <button type="submit" className="btn-secondary">
                        {statusActionLabels[next] ?? next}
                      </button>
                    </form>
                  ))}
                </div>
              )}

              <details className="mt-3">
                <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-brand-700">
                  Meddelanden till hyresgästen ({repliesByRequest.get(r.id)?.length ?? 0})
                </summary>
                <ul className="mt-3 space-y-2">
                  {repliesByRequest.get(r.id)?.map((reply) => (
                    <li key={reply.id} className="rounded bg-stone-50 p-3 text-sm">
                      <p className="font-semibold">{reply.authorName} · {new Date(reply.createdAt).toLocaleString("sv-SE")}</p>
                      <p className="whitespace-pre-wrap">{reply.body}</p>
                    </li>
                  ))}
                </ul>
                {canUpdate && (
                  <ActionForm action={replyToMaintenanceAction} initialOperationId={randomUUID()} submitLabel="Skicka svar" className="mt-3 space-y-2">
                    <input type="hidden" name="requestId" value={r.id} />
                    <label htmlFor={`reply-${r.id}`} className="label">Skriv ett meddelande som hyresgästen ser</label>
                    <textarea id={`reply-${r.id}`} name="body" maxLength={4000} required rows={3} className="input" />
                  </ActionForm>
                )}
              </details>

              <details className="mt-3">
                <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-brand-700">
                  Interna anteckningar ({notesByRequest.get(r.id)?.length ?? 0})
                </summary>
                <div className="mt-3">
                  <NotesPanel
                    entityType="MAINTENANCE_REQUEST"
                    entityId={r.id}
                    notes={notesByRequest.get(r.id) ?? []}
                    canWrite={canUpdate}
                  />
                </div>
              </details>

              {canCreateWO && !r.workOrders.some(wo=>!["CANCELLED","INVOICED"].includes(wo.status)) && !["CLOSED", "REJECTED"].includes(r.status) && (
                <details className="mt-3">
                  <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-brand-700">
                    Skapa arbetsorder
                  </summary>
                  <div className="mt-3">
                    <ActionForm action={createWorkOrderAction} submitLabel="Skapa arbetsorder">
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
                        <div>
                          <label htmlFor={`access-${r.id}`} className="label">Tillträdesinformation</label>
                          <input
                            id={`access-${r.id}`}
                            name="accessInfo"
                            className="input"
                            defaultValue={r.masterKeyAllowed ? "Huvudnyckel tillåten." : "Kontakta hyresgäst för tillträde."}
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
      {!detailId && <AdminPagination page={page} total={total} query={filters} />}
    </div>
  );
}
