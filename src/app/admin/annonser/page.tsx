import { formatListingDeadline } from "@/lib/listing-deadline";
import { AdminEditDetails, EditTextField } from "@/components/admin/AdminEditDetails";
import { updateListingAction } from "../listing-edit-actions";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission, propertyScopeForPermission, propertyScopeIncludes } from "@/lib/permissions";
import { scheduleViewingAction } from "./viewing-actions";
import { ActionForm } from "@/components/admin/ActionForm";
import { DangerActionForm } from "@/components/admin/DangerActionForm";
import { NewListingChoices } from "@/components/admin/NewListingChoices";
import { ListingUploadForm } from "@/components/admin/ListingUploadForm";
import { ListingMediaManager } from "@/components/admin/ListingMediaManager";
import { NotesPanel } from "@/components/admin/NotesPanel";
import {
  createListingAction,
  changeListingStatusAction,
  deleteListingAction,
  uploadListingMediaAction,
} from "../actions";
import { listNotesForEntities } from "@/lib/repositories/notes";
import { listingTransitions } from "@/lib/state-machines";
import { ADMIN_PAGE_SIZE, AdminPagination, parseAdminPage } from "@/components/admin/AdminPagination";
import { listAdminListings } from "@/lib/repositories/admin-records";

export const metadata = { title: "Admin – Annonser" };

const statusLabels: Record<string, string> = {
  DRAFT: "Utkast", SCHEDULED: "Schemalagd", PUBLISHED: "Publicerad",
  PAUSED: "Pausad", UNPUBLISHED: "Avpublicerad", COMPLETED: "Avslutad",
};

export default async function AdminListingsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[]; sida?: string | string[]; vy?: string | string[]; hantera?: string | string[]; status?: string | string[]; kategori?: string | string[]; objekt?: string | string[]; fastighet?: string | string[]; objektsok?: string | string[]; soktyp?: string | string[] }> }) {
  const user = await getCurrentUser();
  if (!user?.organizationId) redirect("/admin");
  const readScope = propertyScopeForPermission(user, "listings", "read");
  if (readScope?.length === 0) redirect("/admin");

  const { q: search, sida, vy, hantera, status: rawStatus, kategori, objekt, fastighet, objektsok, soktyp } = await searchParams;
  const uuid = (value: unknown) => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ? value : undefined;
  const unitId = uuid(objekt);
  const propertyId = uuid(fastighet);
  const choiceSearch = typeof objektsok === "string" ? objektsok.trim().slice(0, 120) : "";
  const choiceAddress = soktyp === "adress";
  const categories: Record<string, string> = { RENTAL: "Uthyrning", SALE: "Försäljning", COMMERCIAL: "Lokal", PARKING: "Parkering" };
  const status = typeof rawStatus === "string" && Object.hasOwn(statusLabels, rawStatus) ? rawStatus : "";
  const category = typeof kategori === "string" && Object.hasOwn(categories, kategori) ? kategori : "";
  const detailId = typeof hantera === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(hantera) ? hantera : undefined;
  if (hantera && !detailId) redirect("/admin/annonser");
  const q = typeof search === "string" ? search.trim().slice(0, 120) : undefined;
  const page = parseAdminPage(sida);
  const createScope = propertyScopeForPermission(user, "listings", "create");
  const canCreate = createScope === null || createScope.length > 0;
  const creating = !detailId && vy === "ny" && canCreate;
  const { listings, units, total } = await listAdminListings(
    user.organizationId, detailId ? undefined : q, detailId ? 0 : (page - 1) * ADMIN_PAGE_SIZE, detailId ? 1 : ADMIN_PAGE_SIZE, readScope, creating ? createScope : [], detailId, detailId ? {} : creating ? { choiceUnitId: unitId, choiceSearch: unitId ? undefined : choiceSearch, choiceAddress } : { status, category, unitId, propertyId },
  );

  const notesByListing = await listNotesForEntities({
    organizationId: user.organizationId,
    entityType: "LISTING",
    entityIds: detailId ? listings.map((listing) => listing.id) : [],
  });

  const updateScope = propertyScopeForPermission(user, "listings", "update");
  const applicationsScope = propertyScopeForPermission(user, "applications", "read");
  const deleteScope = propertyScopeForPermission(user, "listings", "delete");
  const canWriteNotes = hasPermission(user.permissions, "listings", "update");
  const filters: Record<string,string> = { ...(q ? { q } : {}), ...(status ? { status } : {}), ...(category ? { kategori: category } : {}), ...(unitId ? { objekt: unitId } : {}), ...(propertyId ? { fastighet: propertyId } : {}) };
  const listParams = { ...filters, sida: String(page) };
  const listHref = `/admin/annonser?${new URLSearchParams(listParams)}`;
  const detailHref = (id: string) => `/admin/annonser?${new URLSearchParams({ ...listParams, hantera: id })}`;
  const selected = detailId ? listings[0] : undefined;

  function renderListingActions(l: (typeof listings)[number]) {
    const propertyId = l.unit?.propertyId;
    const canUpdate = propertyScopeIncludes(updateScope, propertyId);
    const canDelete = propertyScopeIncludes(deleteScope, propertyId);
    return <div className="space-y-5">
                  {canUpdate && (
                    <div className="space-y-2">
                      <AdminEditDetails key={l.updatedAt} id={l.id} updatedAt={l.updatedAt} action={updateListingAction}>
                        <EditTextField id={`title-${l.id}`} name="title" label="Rubrik" value={l.title} required />
                        <div>
                          <label htmlFor={`description-${l.id}`} className="label">Beskrivning</label>
                          <textarea id={`description-${l.id}`} name="description" className="input" rows={4} defaultValue={l.description} required />
                        </div>
                        {l.category==="SALE" ? <EditTextField id={`price-${l.id}`} name="price" label="Pris (tomt = objektets pris)" value={l.price} step="0.01" /> : <EditTextField id={`rent-${l.id}`} name="rent" label="Hyra (tomt = objektets hyra)" value={l.rent} step="0.01" />}
                        <input type="hidden" name={l.category==="SALE"?"rent":"price"} value={l.category==="SALE"?(l.rent??""):(l.price??"")} />
                        <label className="block"><span className="label">Tillträde</span><input name="moveInDate" type="date" className="input" defaultValue={l.moveInDate?.slice(0,10)??""}/></label>
                        <label className="block"><span className="label">Sista ansökningsdag</span><input name="applicationDeadline" type="date" className="input" defaultValue={l.applicationDeadline?formatListingDeadline(l.applicationDeadline):""}/></label>
                        <EditTextField id={`contact-name-${l.id}`} name="contactName" label="Kontaktperson" value={l.contactName}/>
                        <EditTextField id={`contact-email-${l.id}`} name="contactEmail" label="Kontaktmejl" value={l.contactEmail}/>
                        <EditTextField id={`contact-phone-${l.id}`} name="contactPhone" label="Kontakttelefon" value={l.contactPhone}/>
                      </AdminEditDetails>
                      {l.status === "DRAFT" && (
                        <p className="text-xs text-stone-600">Publicering görs manuellt.</p>
                      )}
                      <div className="flex flex-wrap gap-1.5">
                      {(listingTransitions[l.status] ?? []).map((next) => (
                        <ActionForm key={next} action={changeListingStatusAction}
                          submitLabel={statusLabels[next]} className="space-y-1"
                          submitClassName="rounded border border-stone-300 px-2 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-60">
                          <input type="hidden" name="listingId" value={l.id} />
                          <input type="hidden" name="expectedStatus" value={l.status} />
                          <input type="hidden" name="toStatus" value={next} />
                        </ActionForm>
                      ))}
                      </div>
                      {["DRAFT", "SCHEDULED", "PUBLISHED"].includes(l.status) && (
                        <details>
                          <summary className="cursor-pointer text-xs font-semibold text-brand-700">Lägg till visning</summary>
                          <ActionForm action={scheduleViewingAction} submitLabel="Spara visning" className="mt-2 min-w-60 space-y-2">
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
                        <summary className="cursor-pointer text-xs font-semibold text-brand-700">Lägg till media</summary>
                        <div className="mt-2 min-w-[260px]">
                          <ListingUploadForm action={uploadListingMediaAction} submitLabel="Ladda upp">
                            <input type="hidden" name="listingId" value={l.id} />
                            <input type="hidden" name="unitId" value={l.unitId} />
                            <div>
                              <label htmlFor={`images-${l.id}`} className="label">Bilder</label>
                              <input id={`images-${l.id}`} name="images" type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple className="input" />
                            </div>
                            <div>
                              <label htmlFor={`floorplans-${l.id}`} className="label">Planritningar</label>
                              <input id={`floorplans-${l.id}`} name="floorplans" type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple className="input" />
                            </div>
                          </ListingUploadForm>
                        </div>
                      </details>
                      <details>
                        <summary className="cursor-pointer text-xs font-semibold text-brand-700">
                          Hantera bilder ({l.unit.media.length})
                        </summary>
                        <div className="mt-2 min-w-[280px]">
                          <ListingMediaManager media={l.unit.media} />
                        </div>
                      </details>

                    </div>
                  )}
                      <details>
                        <summary className="cursor-pointer text-xs font-semibold text-brand-700">
                          Anteckningar ({notesByListing.get(l.id)?.length ?? 0})
                        </summary>
                        <div className="mt-2 min-w-[280px]">
                          <NotesPanel
                            entityType="LISTING"
                            entityId={l.id}
                            notes={notesByListing.get(l.id) ?? []}
                            canWrite={canWriteNotes && canUpdate}
                          />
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

      {!creating && !detailId && <>
      <form method="GET" className="card flex flex-wrap items-end gap-3 p-4">
        {unitId && <input type="hidden" name="objekt" value={unitId} />}{propertyId && <input type="hidden" name="fastighet" value={propertyId} />}
        <div className="w-full sm:w-auto sm:flex-1"><label htmlFor="q" className="label">Sök annons</label><input id="q" name="q" type="search" maxLength={120} defaultValue={q ?? ""} placeholder="Sök annonsrubrik …" className="input" /></div>
        <div><label htmlFor="status" className="label">Status</label><select id="status" name="status" defaultValue={status} className="input"><option value="">Alla</option>{Object.entries(statusLabels).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        <div><label htmlFor="kategori" className="label">Kategori</label><select id="kategori" name="kategori" defaultValue={category} className="input"><option value="">Alla</option>{Object.entries(categories).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        <button type="submit" className="btn-primary">Filtrera</button><Link href="/admin/annonser" className="btn-secondary">Rensa</Link>
      </form>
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
              <tr role="row"><td role="cell" colSpan={8} className="px-4 py-8 text-center text-stone-500">{q ? "Inga annonser matchar sökningen." : "Inga annonser på den här sidan."}</td></tr>
            )}
            {listings.map((l) => {
              const propertyId = l.unit?.propertyId;
              const canReadApplications = propertyScopeIncludes(applicationsScope, propertyId);
              return (
              <tr role="row" key={l.id} className="hover:bg-stone-50">
                <td role="cell" data-label="Rubrik" className="px-4 py-3 font-medium text-stone-900">
                  <Link href={`/admin/annonser/${l.id}/forhandsvisning`} className="hover:underline">{l.title}</Link>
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
                    <Link href={`/admin/ansokningar?annons=${encodeURIComponent(l.id)}`} className="text-brand-700 underline" aria-label={`Visa ansökningar för ${l.title}`}>
                      {l._count.applications}
                    </Link>
                  ) : l._count.applications}
                </td>
                <td role="cell" data-label="Favoriter" className="px-4 py-3 text-right">{l._count.favorites}</td>
                <td role="cell" data-label="Media" className="px-4 py-3 text-right">{l.unit?.media?.length ?? 0}</td>
                <td role="cell" data-label="Åtgärder" className="px-4 py-3">
                  <Link href={detailHref(l.id)} className="btn-secondary">Hantera annons</Link>
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <AdminPagination page={page} total={total} query={filters} />

      </>}
      {detailId && (selected?.unit ? (
        <article className="card space-y-5 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h2 className="text-xl font-semibold break-words">{selected.title}</h2><p className="text-sm text-stone-600">{selected.unit.address} · {selected.unit.unitNumber}</p><p className="mt-2 text-sm font-semibold">{statusLabels[selected.status] ?? selected.status}</p></div>
            <div className="flex flex-wrap gap-2">
              <Link href={`/admin/annonser/${selected.id}/forhandsvisning`} className="btn-secondary">Förhandsgranska</Link>
              {propertyScopeIncludes(applicationsScope, selected.unit.propertyId) && <Link href={`/admin/ansokningar?annons=${encodeURIComponent(selected.id)}`} className="btn-secondary">Ansökningar ({selected._count.applications})</Link>}
            </div>
          </div>
          {renderListingActions(selected)}
        </article>
      ) : <div className="card p-6">Annonsen eller dess objekt kunde inte hittas.</div>)}
      {creating && (
        <section aria-labelledby="ny-annons" className="card p-5">
          <h2 id="ny-annons" tabIndex={-1} className="mb-2 scroll-mt-32 font-semibold text-stone-900">Annonsuppgifter</h2>
          <p className="mb-4 text-sm text-stone-600">Välj objekt och fyll i annonsen. Den sparas som utkast så att du kan granska den innan publicering.</p>
          <form method="GET" className="mb-5 rounded-lg bg-stone-50 p-3 flex flex-wrap items-end gap-3">
            <input type="hidden" name="vy" value="ny" />
            <div className="min-w-0 flex-1"><label htmlFor="objektsok" className="label">Sök i hela beståndet innan du fyller i annonsen</label><input id="objektsok" name="objektsok" type="search" maxLength={120} defaultValue={choiceSearch} className="input" /></div>
            <div><label htmlFor="soktyp" className="label">Sök på</label><select id="soktyp" name="soktyp" className="input" defaultValue={choiceAddress ? "adress" : "nummer"}><option value="nummer">Objektsnummer</option><option value="adress">Adress</option></select></div>
            <button className="btn-secondary" type="submit">Sök objekt</button>
          </form>
          {units.length >= 1000 && <p className="mb-3 text-sm text-stone-600">Högst 1 000 objekt visas. Sök ovan för att hitta fler.</p>}
          {units.length === 0 ? (
            <p className="text-sm text-stone-500">Inga tillgängliga objekt i urvalet. Ändra sökningen eller skapa ett objekt först.</p>
          ) : (
            <ListingUploadForm action={createListingAction} submitLabel="Skapa annons (utkast)">
              <div className="grid gap-4 sm:grid-cols-2">
                <NewListingChoices key={unitId ?? choiceSearch + String(choiceAddress)} initialUnitId={unitId} units={units.map(u => ({ id: String(u.id), label: `${u.unitNumber} · ${u.address}, ${u.city}`, rent: u.rent == null ? "" : String(u.rent), price: u.price == null ? "" : String(u.price) }))} />
                <div className="sm:col-span-2">
                  <label htmlFor="title" className="label">Rubrik</label>
                  <input id="title" name="title" required className="input" placeholder="T.ex. Ljus 3:a med balkong i Innerstaden" />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="description" className="label">Beskrivning</label>
                  <textarea id="description" name="description" required rows={4} className="input" />
                </div>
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
                  <input id="contactName" name="contactName" className="input" />
                </div>
                <div>
                  <label htmlFor="contactEmail" className="label">Kontakt-e-post</label>
                  <input id="contactEmail" name="contactEmail" type="email" className="input" />
                </div>
                <div>
                  <label htmlFor="images" className="label">Bilder på objektet</label>
                  <input id="images" name="images" type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple className="input" />
                </div>
                <div>
                  <label htmlFor="floorplans" className="label">Planritningar</label>
                  <input id="floorplans" name="floorplans" type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple className="input" />
                </div>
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
