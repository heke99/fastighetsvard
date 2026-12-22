import { getBranding } from "@/lib/branding";
import { formatListingDeadline } from "@/lib/listing-deadline";
import { ListingEditor } from "@/components/admin/ListingEditor";
import { readListingPublicationReadiness } from "@/lib/repositories/rental-operations";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission, propertyScopeForPermission, propertyScopeIncludes } from "@/lib/permissions";
import { scheduleViewingAction } from "./viewing-actions";
import { ActionForm } from "@/components/admin/ActionForm";
import { DangerActionForm } from "@/components/admin/DangerActionForm";
import { NewListingChoices } from "@/components/admin/NewListingChoices";
import { listingCategoryForUnitType } from "@/lib/listing-category";
import { ListingFileInput, ListingUploadForm } from "@/components/admin/ListingUploadForm";
import { ListingMediaManager } from "@/components/admin/ListingMediaManager";
import { NotesPanel } from "@/components/admin/NotesPanel";
import {
  createListingAction,
  deleteListingAction,
  uploadListingMediaAction,
} from "../actions";
import { listNotesPage } from "@/lib/repositories/notes";
import { listingTransitions } from "@/lib/state-machines";
import { AdminPagination, parseAdminPage, parseAdminPageSize } from "@/components/admin/AdminPagination";
import { listAdminListings } from "@/lib/repositories/admin-records";
import { listingPropertyChoices } from "@/lib/repositories/listing-property-choices";
import { ReportPropertyPicker } from "../rapporter/ReportPropertyPicker";

export const metadata = { title: "Admin – Annonser" };

const statusLabels: Record<string, string> = {
  DRAFT: "Utkast", SCHEDULED: "Schemalagd", PUBLISHED: "Publicerad",
  PAUSED: "Pausad", UNPUBLISHED: "Avpublicerad", COMPLETED: "Avslutad",
};

export default async function AdminListingsPage({ searchParams }: { searchParams: Promise<{ sidstorlek?: string | string[]; raderad?: string | string[]; q?: string | string[]; sida?: string | string[]; vy?: string | string[]; hantera?: string | string[]; kopiera?: string | string[]; status?: string | string[]; kategori?: string | string[]; objekt?: string | string[]; fastighet?: string | string[]; objektsok?: string | string[]; soktyp?: string | string[]; anteckningssida?: string | string[] }> }) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId) redirect("/admin");
  const readScope = propertyScopeForPermission(user, "listings", "read");
  if (readScope?.length === 0) redirect("/admin");

  const { q: search, sida, vy, raderad, hantera, kopiera, status: rawStatus, kategori, objekt, fastighet, objektsok, soktyp } = await searchParams;
  const uuid = (value: unknown) => typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value) ? value : undefined;
  const unitId = uuid(objekt);
  const propertyId = uuid(fastighet);
  const choiceSearch = typeof objektsok === "string" ? objektsok.trim().slice(0, 120) : "";
  const choiceAddress = soktyp === "adress";
  const categories: Record<string, string> = { RENTAL: "Uthyrning", COMMERCIAL: "Lokal" };
  const status = typeof rawStatus === "string" && Object.hasOwn(statusLabels, rawStatus) ? rawStatus : "";
  const category = typeof kategori === "string" && Object.hasOwn(categories, kategori) ? kategori : "";
  const detailId = typeof hantera === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(hantera) ? hantera : undefined;
  if (hantera && !detailId) redirect("/admin/annonser");
  const q = typeof search === "string" ? search.trim().slice(0, 120) : undefined;
  const pageSize = parseAdminPageSize((await searchParams).sidstorlek);
  const page = parseAdminPage(sida, pageSize);
  const createScope = propertyScopeForPermission(user, "listings", "create");
  const canCreate = createScope === null || createScope.length > 0;
  const creating = !detailId && vy === "ny" && canCreate;
  const copyId = creating ? uuid(kopiera) : undefined;
  if (creating && kopiera && !copyId) notFound();
  const copySource = copyId ? (await listAdminListings(user.organizationId, undefined, 0, 1, readScope, [], copyId)).listings[0] : null;
  if (copyId && (!copySource?.unit || !propertyScopeIncludes(createScope, copySource.unit.propertyId))) notFound();
  const selectedUnitId = copySource?.unitId ?? unitId;
  const branding = getBranding();
  const selectedProperty = !creating && !detailId && propertyId ? (await listingPropertyChoices("", 1, propertyId))?.items[0] ?? null : null;
  if (!creating && !detailId && propertyId && !selectedProperty) notFound();
  const { listings, units, total } = await listAdminListings(
    user.organizationId, detailId ? undefined : q, detailId ? 0 : (page - 1) * pageSize, detailId ? 1 : pageSize, readScope, creating ? createScope : [], detailId, detailId ? {} : creating ? { choiceUnitId: selectedUnitId, choiceSearch: selectedUnitId ? undefined : choiceSearch, choiceAddress } : { status, category, unitId, propertyId },
  );

  const awaitedNotesPage = (await searchParams).anteckningssida;
  const notePage = parseAdminPage(awaitedNotesPage, pageSize);
  const noteHistory = detailId && listings[0]?.id === detailId
    ? await listNotesPage({ organizationId: user.organizationId, entityType: "LISTING", entityId: detailId, page: notePage, pageSize })
    : { items: [], total: 0 };

  const updateScope = propertyScopeForPermission(user, "listings", "update");
  const applicationsScope = propertyScopeForPermission(user, "applications", "read");
  const deleteScope = propertyScopeForPermission(user, "listings", "delete");
  const canWriteNotes = hasPermission(user.permissions, "listings", "update");
  const filters: Record<string,string> = { sidstorlek: String(pageSize), ...(q ? { q } : {}), ...(status ? { status } : {}), ...(category ? { kategori: category } : {}), ...(unitId ? { objekt: unitId } : {}), ...(propertyId ? { fastighet: propertyId } : {}) };
  const listParams = { ...filters, sida: String(page), sidstorlek: String(pageSize) };
  const listHref = `/admin/annonser?${new URLSearchParams(listParams)}`;
  const detailHref = (id: string) => `/admin/annonser?${new URLSearchParams({ ...listParams, hantera: id })}`;
  const selected = detailId ? listings[0] : undefined;
  if (detailId && !selected?.unit) notFound();
  const expectedCategory = listingCategoryForUnitType(selected?.unit?.type);
  const categoryMismatch = expectedCategory && selected?.category !== expectedCategory && selected?.status !== "COMPLETED"
    && (selected?.category === "RENTAL" || selected?.category === "COMMERCIAL");
  const publicationReadiness = selected
    ? await readListingPublicationReadiness(selected.id).catch(() => null)
    : null;

  function renderListingActions(l: (typeof listings)[number]) {
    const propertyId = l.unit?.propertyId;
    const canUpdate = propertyScopeIncludes(updateScope, propertyId);
    const canDelete = propertyScopeIncludes(deleteScope, propertyId);
    const media = publicationReadiness?.media ?? l.unit.media;
    return <div className="space-y-5">
                  {hasPermission(user!.permissions, "viewings", "read") && <Link href={`/admin/visningar?annons=${encodeURIComponent(l.id)}`} className="btn-secondary">Visningar och deltagare</Link>}
                  {canUpdate && (
                    <div className="space-y-2">
                      <ListingEditor slug={l.slug} coverUrl={media.find((item: { kind: string }) => item.kind === "IMAGE")?.url} publicationReadiness={publicationReadiness} unitAmount={l.category === "SALE" ? l.unit?.price : l.unit?.rent} mediaCount={media.filter((item: { kind: string }) => item.kind === "IMAGE").length} id={l.id} updatedAt={l.updatedAt} status={l.status} category={l.category}
                        values={{ title: l.title ?? "", description: l.description ?? "", rent: l.rent == null ? "" : String(l.rent), price: l.price == null ? "" : String(l.price),
                          moveInDate: l.moveInDate?.slice(0, 10) ?? "", applicationDeadline: l.applicationDeadline ? formatListingDeadline(l.applicationDeadline) : "",
                          contactName: l.contactName ?? "", contactEmail: l.contactEmail ?? "", contactPhone: l.contactPhone ?? "" }}
                        transitions={(listingTransitions[l.status] ?? []).map(next => ({ value: next, label: next === "PUBLISHED" ? "Publicera annons" : statusLabels[next] }))} />
                      {["DRAFT", "SCHEDULED", "PUBLISHED"].includes(l.status) && (
                        <details>
                          <summary className="min-h-11 cursor-pointer py-3 text-xs font-semibold text-brand-700">Lägg till visning</summary>
                          <ActionForm action={scheduleViewingAction} submitLabel="Spara visning" className="mt-2 min-w-0 space-y-2">
                            <input type="hidden" name="listingId" value={l.id} />
                            <label className="block">
                              <span className="label">Visningstyp</span>
                              <select name="kind" className="input" defaultValue="GROUP">
                                <option value="GROUP">Gruppvisning</option>
                                <option value="INDIVIDUAL">Individuell visning</option>
                                <option value="DIGITAL">Digital visning</option>
                                <option value="SELF_SERVICE">Självvisning</option>
                              </select>
                            </label>
                            <label className="block"><span className="label">Start (svensk tid)</span><input type="datetime-local" name="startsAt" className="input" required /></label>
                            <label className="block"><span className="label">Slut (svensk tid)</span><input type="datetime-local" name="endsAt" className="input" required /></label>
                            <label className="block"><span className="label">Antal platser</span><input type="number" name="capacity" className="input" min="1" max="500" required /></label>
                            <label className="block"><span className="label">Offentlig mötesplats (valfritt)</span><input name="location" className="input" maxLength={200} /></label>
                          </ActionForm>
                        </details>
                      )}
                      <details>
                        <summary className="min-h-11 cursor-pointer py-3 text-xs font-semibold text-brand-700">Lägg till media</summary>
                        <div className="mt-2 min-w-0">
                          <ListingUploadForm action={uploadListingMediaAction} submitLabel="Ladda upp">
                            <input type="hidden" name="listingId" value={l.id} />
                            <input type="hidden" name="unitId" value={l.unitId} />
                            <ListingFileInput kind="IMAGE" label="Bilder" />
                            <ListingFileInput kind="FLOORPLAN" label="Planritningar" />
                          </ListingUploadForm>
                        </div>
                      </details>
                      <details>
                        <summary className="min-h-11 cursor-pointer py-3 text-xs font-semibold text-brand-700">
                          Hantera bilder ({media.length})
                        </summary>
                        <div className="mt-2 min-w-0">
                          <ListingMediaManager unitId={l.unitId} media={media} />
                        </div>
                      </details>

                    </div>
                  )}
                      <details open={Boolean((awaitedNotesPage))}>
                        <summary className="min-h-11 cursor-pointer py-3 text-xs font-semibold text-brand-700">
                          Anteckningar ({noteHistory.total})
                        </summary>
                        <div className="mt-2 min-w-0">
                          <NotesPanel
                            entityType="LISTING"
                            entityId={l.id}
                            notes={noteHistory.items}
                            canWrite={canWriteNotes && canUpdate}
                          />
                          <AdminPagination page={notePage} total={noteHistory.total} pageSize={pageSize} parameter="anteckningssida" query={{ ...listParams, hantera: l.id }} />
                        </div>
                      </details>
                  {canDelete && l.status === "DRAFT" && (
                    <div className="mt-2">
                      <DangerActionForm
                        action={deleteListingAction}
                        label="Radera utkast"
                        confirmTitle={`Radera annonsutkastet ${l.title}?`}
                        confirmDescription="Endast utkast utan ansökningar, visningar, erbjudanden och reservationer kan raderas. Publicerade annonser avpubliceras i stället."
                        fields={{ listingId: l.id }}
                      />
                    </div>
                  )}
    </div>;
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-stone-900">{detailId ? "Hantera annons" : creating ? "Skapa annons" : "Annonser"}</h1>
        {detailId || creating ? <Link href={listHref} className="btn-secondary">Till annonser</Link> : canCreate && <Link href="/admin/annonser?vy=ny#ny-annons" className="btn-primary">Ny annons</Link>}
      </header>

      {!detailId && !creating && raderad === "1" && <p role="status" className="rounded-lg bg-brand-50 p-3 text-sm text-brand-900">Annonsutkastet raderades.</p>}
      {!creating && !detailId && <>
      <form action="/admin/annonser" method="get" key={new URLSearchParams(filters).toString()} autoComplete="off" className="card flex flex-wrap items-end gap-3 p-4"><input type="hidden" name="sidstorlek" value={pageSize} />
        {unitId && <input type="hidden" name="objekt" value={unitId} />}
        <div className="w-full sm:w-auto sm:flex-1"><label htmlFor="q" className="label">Sök annons</label><input id="q" name="q" type="search" maxLength={120} defaultValue={q ?? ""} placeholder="Sök annonsrubrik …" className="input" /></div>
        <div><label htmlFor="status" className="label">Status</label><select id="status" name="status" defaultValue={status} className="input"><option value="">Alla</option>{Object.entries(statusLabels).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        <div><label htmlFor="kategori" className="label">Kategori</label><select id="kategori" name="kategori" defaultValue={category} className="input"><option value="">Alla</option>{Object.entries(categories).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        <div className="w-full min-w-0 sm:w-72"><ReportPropertyPicker initial={selectedProperty} endpoint="/admin/annonser/fastighetssok"/></div>
        <button type="submit" className="btn-primary">Filtrera</button><a href="/admin/annonser" className="btn-secondary">Rensa</a>
      </form>
      <nav aria-label="Annonsstatus" className="flex flex-wrap gap-2">{[["", "Alla annonser"], ["DRAFT", "Utkast"], ["PUBLISHED", "Publicerade"], ["COMPLETED", "Avslutade"]].map(([value,label]) => <a key={value} href={`/admin/annonser?${new URLSearchParams({ ...filters, status: value, sida: "1" })}`} aria-current={status === value ? "page" : undefined} className={status === value ? "btn-primary" : "btn-secondary"}>{label}</a>)}</nav>
      <p className="text-sm text-stone-600">{total} annonser i urvalet.</p>

      <div className="card overflow-x-auto">
        <table role="table" className="admin-responsive-table w-full min-w-[820px] text-sm">
          <caption className="sr-only">Annonser</caption>
          <thead role="rowgroup">
            <tr role="row" className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
              <th role="columnheader" scope="col" className="px-4 py-3">Rubrik</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Objekt</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Kategori</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Status</th>
              <th role="columnheader" scope="col" className="px-4 py-3 text-right">Ansökn.</th>
              <th role="columnheader" scope="col" className="px-4 py-3 text-right">Favoriter</th>
              <th role="columnheader" scope="col" className="px-4 py-3 text-right">Media</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Åtgärder</th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="divide-y divide-stone-100">
            {listings.length === 0 && (
              <tr role="row"><td role="cell" colSpan={8} className="px-4 py-8 text-center text-stone-500">{q ? "Vi hittar inga annonser som matchar din sökning." : "Inga annonser på den här sidan."}</td></tr>
            )}
            {listings.map((l) => {
              const propertyId = l.unit?.propertyId;
              const canReadApplications = propertyScopeIncludes(applicationsScope, propertyId);
              return (
              <tr role="row" key={l.id} className="hover:bg-stone-50">
                <td role="cell" data-label="Rubrik" className="px-4 py-3 font-medium text-stone-900">
                  <Link href={`/admin/annonser/${l.id}/forhandsvisning`} className="inline-flex min-h-11 w-full items-center hover:underline">{l.title}</Link>
                </td>
                <td role="cell" data-label="Objekt" className="px-4 py-3">{l.unit?.unitNumber ?? "–"} · {l.unit?.address ?? "Objekt saknas"}</td>
                <td role="cell" data-label="Kategori" className="px-4 py-3">{({ RENTAL: "Uthyrning", SALE: "Försäljning", COMMERCIAL: "Lokal", PARKING: "Parkering" } as Record<string,string>)[l.category] ?? l.category}</td>
                <td role="cell" data-label="Status" className="px-4 py-3">
                  <span className={`badge ${l.status === "PUBLISHED" ? "bg-brand-100 text-brand-800" : "bg-stone-100 text-stone-700"}`}>
                    {statusLabels[l.status]}
                  </span>
                </td>
                <td role="cell" data-label="Ansökn." className="px-4 py-3 text-right">
                  {canReadApplications ? (
                    <Link href={`/admin/ansokningar?annons=${encodeURIComponent(l.id)}`} className="inline-flex h-11 w-11 items-center justify-center text-brand-700 underline" aria-label={`Visa ansökningar för ${l.title}`}>
                      {l._count.applications}
                    </Link>
                  ) : l._count.applications}
                </td>
                <td role="cell" data-label="Favoriter" className="px-4 py-3 text-right">{l._count.favorites}</td>
                <td role="cell" data-label="Media" className="px-4 py-3 text-right">{l.unit?.media?.length ?? 0}</td>
                <td role="cell" data-label="Åtgärder" className="px-4 py-3">
                  <div className="flex flex-wrap gap-2"><Link href={detailHref(l.id)} className="btn-secondary">Hantera annons</Link>{propertyScopeIncludes(createScope, propertyId) && <Link href={`/admin/annonser?vy=ny&kopiera=${encodeURIComponent(l.id)}`} className="btn-secondary">Duplicera som utkast</Link>}</div>
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <AdminPagination page={page} pageSize={pageSize} total={total} query={filters} />

      </>}
      {detailId && (selected?.unit ? (
        <article className="card space-y-5 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h2 className="text-xl font-semibold break-words">{selected.title}</h2><p className="text-sm text-stone-600">{selected.unit.address} · {selected.unit.unitNumber}</p><p className="mt-2 text-sm font-semibold">{statusLabels[selected.status] ?? selected.status}</p></div>
            <div className="flex flex-wrap gap-2">
              {propertyScopeIncludes(createScope, selected.unit.propertyId) && <Link href={`/admin/annonser?vy=ny&kopiera=${encodeURIComponent(selected.id)}`} className="btn-secondary">Duplicera som utkast</Link>}
              <Link href={`/admin/annonser/${selected.id}/forhandsvisning`} className="btn-secondary">Förhandsgranska</Link>
              {propertyScopeIncludes(applicationsScope, selected.unit.propertyId) && <Link href={`/admin/ansokningar?annons=${encodeURIComponent(selected.id)}`} className="btn-secondary">Ansökningar ({selected._count.applications})</Link>}
            </div>
          </div>
          {categoryMismatch && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            Objektet hör till kategorin {categories[expectedCategory]}. Annonsen kan inte visas publikt eller ta emot nya ansökningar. Befintliga ansökningar och erbjudanden ligger kvar.
            {propertyScopeIncludes(createScope, selected.unit.propertyId) && " Använd Duplicera som utkast för att skapa en ny annons i rätt kategori när ärendena är klara."}
          </p>}
          {renderListingActions(selected)}
        </article>
      ) : <div className="card p-6">Annonsen eller dess objekt kunde inte hittas.</div>)}
      {creating && (
        <section aria-labelledby="ny-annons" className="card p-5">
          <h2 id="ny-annons" tabIndex={-1} className="mb-2 scroll-mt-32 font-semibold text-stone-900">Annonsuppgifter</h2>
          <p className="mb-4 text-sm text-stone-600">{copySource ? `Kopia av ”${copySource.title}”. Granska uppgifterna och välj nya datum. Objektets befintliga bilder används. Ansökningar, visningar och publiceringsstatus följer inte med.` : "Välj vilken bostad, lokal eller annat objekt du vill annonsera och fyll i uppgifterna. Annonsen sparas som utkast så att du kan granska den innan publicering."}</p>
          {(
            <ListingUploadForm key={JSON.stringify([copyId, selectedUnitId, choiceSearch, choiceAddress])} action={createListingAction} submitLabel="Skapa annons (utkast)">
              <div className="grid gap-4 sm:grid-cols-2">
                <NewListingChoices key={copyId ?? selectedUnitId ?? choiceSearch + String(choiceAddress)} initialUnitId={selectedUnitId} initialTitle={copySource?.title} initialDescription={copySource?.description} initialRent={copySource?.rent == null ? undefined : String(copySource.rent)} units={units.map(u => ({ id: String(u.id), label: `${u.unitNumber} · ${u.address}, ${u.city} · Fastighets-ID ${u.propertyId}`, rent: u.rent == null ? "" : String(u.rent), price: u.price == null ? "" : String(u.price), title: `${u.address}, ${u.city}`.slice(0, 300), description: String(u.description ?? ""), type: String(u.type) }))} />
                <div>
                  <label htmlFor="moveInDate" className="label">Inflyttningsdatum</label>
                  <input id="moveInDate" name="moveInDate" type="date" className="input" />
                </div>
                <div>
                  <label htmlFor="applicationDeadline" className="label">Sista ansökningsdag</label>
                  <input id="applicationDeadline" name="applicationDeadline" type="date" className="input" />
                </div>
                <div>
                  <label htmlFor="contactName" className="label">Kontaktperson</label>
                  <input id="contactName" name="contactName" defaultValue={copySource?.contactName ?? branding.brandName} maxLength={200} className="input" />
                </div>
                <div>
                  <label htmlFor="contactEmail" className="label">Kontakt-e-post</label>
                  <input id="contactEmail" name="contactEmail" type="email" defaultValue={copySource?.contactEmail ?? branding.leasingEmail} maxLength={200} className="input" />
                </div>
                <div><label htmlFor="contactPhone" className="label">Kontakttelefon (valfritt)</label><input id="contactPhone" name="contactPhone" type="tel" defaultValue={copySource?.contactPhone ?? branding.phone?.display ?? ""} maxLength={40} className="input" /></div>
                <ListingFileInput kind="IMAGE" label="Bilder på objektet" />
                <ListingFileInput kind="FLOORPLAN" label="Planritningar" />
                <p className="sm:col-span-2 text-xs text-stone-500">
                  Högst 12 filer per uppladdning och 15 MB per fil. Media kopplas till objektet och visas på dess publika annonser.
                </p>
              </div>
              <label className="flex items-center gap-2 text-sm text-stone-700">
                <input type="checkbox" name="featured" value="1" className="h-4 w-4 rounded border-stone-300 text-brand-700" />
                Visa som utvalt objekt på startsidan
              </label>
            </ListingUploadForm>
          )}
        </section>
      )}
    </div>
  );
}
