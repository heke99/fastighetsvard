import {AdminPagination,parseAdminPage} from "@/components/admin/AdminPagination";
import { AdminEditDetails, EditTextField } from "@/components/admin/AdminEditDetails";
import { updateUnitAction } from "../listing-edit-actions";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission, propertyScopeForPermission, propertyScopeIncludes } from "@/lib/permissions";
import { formatSek } from "@/components/ListingCard";
import { ActionForm } from "@/components/admin/ActionForm";
import { DangerActionForm } from "@/components/admin/DangerActionForm";
import { NotesPanel } from "@/components/admin/NotesPanel";
import { createUnitAction, deleteUnitAction } from "../actions";
import { listAdminUnits } from "@/lib/repositories/admin-records";
import { listNotesForEntities } from "@/lib/repositories/notes";

export const metadata = { title: "Admin – Objekt" };

const statusLabels: Record<string, string> = {
  available: "Lediga (publicerade och ansökan öppen)",
  DRAFT: "Utkast", NOT_PUBLISHED: "Ej publicerad", UPCOMING: "Kommande",
  PUBLISHED: "Publicerad", APPLICATION_OPEN: "Ansökan öppen", VIEWING: "Visning",
  OFFER_SENT: "Erbjudande skickat", RESERVED: "Reserverad", CONTRACT_SENT: "Avtal skickat",
  RENTED: "Uthyrd", FOR_SALE: "Till salu", BIDDING: "Budgivning", SOLD: "Såld",
  RENOVATING: "Renoveras", BLOCKED: "Spärrad", NOT_RENTABLE: "Ej uthyrningsbar", ARCHIVED: "Arkiverad",
};

export default async function AdminUnitsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; sida?:string|string[]; vy?:string|string[]; fastighet?:string|string[]; q?:string|string[]; adress?:string|string[]; objekt?:string|string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user?.organizationId || !hasPermission(user.permissions, "units", "read")) {
    redirect("/admin");
  }
  const {status,sida,vy,fastighet,q:rawQuery,adress,objekt}=await searchParams;
  const detailId = typeof objekt === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(objekt) ? objekt : undefined;
  if (objekt && !detailId) redirect("/admin/objekt");
  const propertyId = typeof fastighet === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(fastighet) ? fastighet : "";
  const q = typeof rawQuery === "string" ? rawQuery.trim().slice(0,120) : "";
  const address = typeof adress === "string" ? adress.trim().slice(0,120) : "";
  const page=parseAdminPage(sida);

  const { units, properties,total } = await listAdminUnits(
    user.organizationId,
    detailId ? undefined : status && Object.hasOwn(statusLabels,status) ? status : undefined, detailId ? 1 : page, detailId ? { unitId: detailId } : { propertyId, unitNumber: q, address }
  );

  const notesByUnit = await listNotesForEntities({
    organizationId: user.organizationId,
    entityType: "UNIT",
    entityIds: detailId ? units.map((unit) => unit.id) : [],
  });

  const canCreate = hasPermission(user.permissions, "units", "create");
  const canUpdate = hasPermission(user.permissions, "units", "update");
  const canDelete = hasPermission(user.permissions, "units", "delete");
  const creating = !detailId && vy === "ny" && canCreate;
  const selected = detailId ? units[0] : undefined;
  if (detailId && !selected) notFound();
  const listingRead = propertyScopeForPermission(user, "listings", "read");
  const listingCreate = propertyScopeForPermission(user, "listings", "create");
  const selectedProperty = properties.find(p => p.id === propertyId);
  const filters: Record<string,string> = { ...(status && Object.hasOwn(statusLabels,status) ? { status } : {}), ...(propertyId ? { fastighet: propertyId } : {}), ...(q ? { q } : {}), ...(address ? { adress: address } : {}) };

  function renderUnitActions(u: (typeof units)[number]) {
    return (                    <div className="space-y-3">
                      {canUpdate && (
                        <AdminEditDetails key={u.updatedAt} id={u.id} updatedAt={u.updatedAt} action={updateUnitAction}>
                          <EditTextField id={`address-${u.id}`} name="address" label="Adress" value={u.address} required />
                          <EditTextField id={`city-${u.id}`} name="city" label="Ort" value={u.city} required />
                          <EditTextField id={`rent-${u.id}`} name="rent" label="Hyra (kr/mån)" value={u.rent} step="0.01" />
                          <EditTextField id={`price-${u.id}`} name="price" label="Försäljningspris (kr)" value={u.price} step="0.01" />
                        </AdminEditDetails>
                      )}
                      <details>
                        <summary className="cursor-pointer text-xs font-semibold text-brand-700">
                          Anteckningar ({notesByUnit.get(u.id)?.length ?? 0})
                        </summary>
                        <div className="mt-2 min-w-[280px]">
                          <NotesPanel
                            entityType="UNIT"
                            entityId={u.id}
                            notes={notesByUnit.get(u.id) ?? []}
                            canWrite={canUpdate}
                          />
                        </div>
                      </details>
                      {canDelete && (
                        <DangerActionForm
                          action={deleteUnitAction}
                          label="Radera"
                          confirmTitle={`Radera objektet ${u.unitNumber}?`}
                          confirmDescription="Objektet kan bara raderas utan avtalshistorik, annonser, felanmälningar och fakturor. Bilder tas bort ur lagringen. Åtgärden går inte att ångra."
                          fields={{ unitId: u.id }}
                        />
                      )}
                    </div>);
  }
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-stone-900">{detailId ? "Objektöversikt" : creating ? "Nytt objekt" : "Objekt"}</h1>
        {creating || detailId ? <Link href={`/admin/objekt?${new URLSearchParams({ ...filters, sida: String(page) })}`} className="btn-secondary">Till objekt</Link> : canCreate && <Link href={`/admin/objekt?${new URLSearchParams({ ...filters, vy: "ny" })}`} className="btn-primary">Nytt objekt</Link>}
        {!creating && !detailId && <form method="GET" className="card flex w-full flex-wrap items-end gap-3 p-3">
          <div><label htmlFor="q" className="label">Objektsnummer</label><input id="q" name="q" type="search" maxLength={120} defaultValue={q} className="input" /></div>
          <div><label htmlFor="adress" className="label">Adress</label><input id="adress" name="adress" type="search" maxLength={120} defaultValue={address} className="input" /></div>
          <div><label htmlFor="fastighet" className="label">Fastighet</label><select id="fastighet" name="fastighet" defaultValue={propertyId} className="input"><option value="">Alla</option>{properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          <div>
          <label htmlFor="status" className="text-sm text-stone-600">Status:</label>
          <select id="status" name="status" defaultValue={status ?? ""} className="input w-auto py-1.5">
            <option value="">Alla</option>
            {Object.entries(statusLabels).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
          </div><button type="submit" className="btn-primary">Filtrera</button><Link href="/admin/objekt" className="btn-secondary">Rensa</Link>
        </form>}
      </header>

      {!creating && !detailId && <>
      <div className="card overflow-x-auto">
        <table role="table" className="admin-responsive-table w-full min-w-[760px] text-sm">
          <caption className="sr-only">Objekt</caption>
          <thead role="rowgroup">
            <tr role="row" className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
              <th role="columnheader" scope="col" className="px-4 py-3">Objektsnr</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Typ</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Adress</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Fastighet</th>
              <th role="columnheader" scope="col" className="px-4 py-3 text-right">Hyra/Pris</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Status</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Hyresgäst</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Åtgärder</th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="divide-y divide-stone-100">
            {units.length === 0 && (
              <tr role="row"><td role="cell" colSpan={8} className="px-4 py-8 text-center text-stone-500">
                Inga objekt matchade filtret.{canCreate ? " Välj Nytt objekt för att skapa ett." : ""}
              </td></tr>
            )}
            {units.map((u) => {
              const tenants = u.contracts.flatMap((contract) =>
                contract.parties
                  .filter((party) => ["TENANT", "CO_TENANT"].includes(party.role) && party.person)
                  .map((party) => ({ ...party.person, role: party.role }))
              );
              return (
                <tr role="row" key={u.id} className="align-top hover:bg-stone-50">
                  <td role="cell" data-label="Objektsnr" className="px-4 py-3 font-medium text-stone-900">{u.unitNumber}</td>
                  <td role="cell" data-label="Typ" className="px-4 py-3">{u.type}</td>
                  <td role="cell" data-label="Adress" className="px-4 py-3">{u.address}, {u.city}</td>
                  <td role="cell" data-label="Fastighet" className="px-4 py-3">{u.property?.name ?? "Fastighet saknas"}</td>
                  <td role="cell" data-label="Hyra/Pris" className="px-4 py-3 text-right">
                    {u.rent ? `${formatSek(u.rent)} kr/mån` : u.price ? `${formatSek(u.price)} kr` : "–"}
                  </td>
                  <td role="cell" data-label="Status" className="px-4 py-3">
                    <span className="badge bg-stone-100 text-stone-700">{statusLabels[u.status]}</span>
                  </td>
                  <td role="cell" data-label="Hyresgäst" className="px-4 py-3">
                    {tenants.length > 0
                      ? tenants.map((tenant) => `${tenant.firstName} ${tenant.lastName}${tenant.role === "CO_TENANT" ? " (medhyresgäst)" : ""}`).join(", ")
                      : "–"}
                  </td>
                  <td role="cell" data-label="Åtgärder" className="px-4 py-3">
                    <Link href={`/admin/objekt?${new URLSearchParams({ ...filters, sida: String(page), objekt: u.id })}`} className="btn-secondary">Öppna objekt</Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <AdminPagination page={page} total={total} query={filters}/>

      </>}
      {detailId && (selected ? <article className="card space-y-5 p-5">
        <div><h2 className="text-xl font-semibold break-words">{selected.unitNumber} · {selected.address}</h2><p className="text-sm text-stone-600">{selected.city} · {selected.property?.name ?? "Fastighet saknas"}</p><p className="mt-2 text-sm font-semibold">{statusLabels[selected.status] ?? selected.status}</p></div>
        <dl className="grid gap-3 sm:grid-cols-2 text-sm"><div><dt className="text-stone-600">Hyra</dt><dd className="font-semibold">{selected.rent != null ? `${formatSek(selected.rent)} kr/mån` : "–"}</dd></div><div><dt className="text-stone-600">Pris</dt><dd className="font-semibold">{selected.price != null ? `${formatSek(selected.price)} kr` : "–"}</dd></div><div><dt className="text-stone-600">Tillgängligt från</dt><dd>{selected.availableFrom ? new Date(selected.availableFrom).toLocaleDateString("sv-SE") : "–"}</dd></div></dl>
        <div className="flex flex-wrap gap-2">
          {selected.propertyId && hasPermission(user.permissions, "properties", "read") && <Link href={`/admin/fastigheter?fastighet=${encodeURIComponent(selected.propertyId)}`} className="btn-secondary">Öppna fastighet</Link>}
          {propertyScopeIncludes(listingRead, selected.propertyId) && <Link href={`/admin/annonser?objekt=${encodeURIComponent(selected.id)}`} className="btn-secondary">Visa annonser</Link>}
          {propertyScopeIncludes(listingRead, selected.propertyId) && propertyScopeIncludes(listingCreate, selected.propertyId) && ["NOT_PUBLISHED","UPCOMING","DRAFT","PUBLISHED"].includes(selected.status) && <Link href={`/admin/annonser?vy=ny&objekt=${encodeURIComponent(selected.id)}`} className="btn-primary">Skapa annons</Link>}
          {hasPermission(user.permissions, "maintenance", "read") && <Link href={`/admin/felanmalan?objekt=${encodeURIComponent(selected.id)}`} className="btn-secondary">Visa felanmälningar</Link>}
        </div>
        {hasPermission(user.permissions, "contracts", "read") && <section className="border-t pt-4"><h3 className="font-semibold">Aktiva avtal</h3>{selected.contracts.length ? <ul className="mt-2 space-y-2">{selected.contracts.map(contract => <li key={contract.id} className="text-sm"><p>{contract.contractNumber}</p>{hasPermission(user.permissions, "persons", "read") && contract.parties.filter(p => p.person && ["TENANT","CO_TENANT"].includes(p.role)).map(p => <p key={p.id}>{p.person.protectedIdentity ? "Skyddad person" : <Link className="text-brand-700 underline" href={`/admin/hyresgaster/${p.person.id}`}>{p.person.firstName} {p.person.lastName}</Link>}</p>)}</li>)}</ul> : <p className="mt-2 text-sm text-stone-600">Inga aktiva avtal.</p>}</section>}
        {renderUnitActions(selected)}
      </article> : <div className="card p-6">Objektet kunde inte hittas.</div>)}
      {creating && (
        <section aria-labelledby="nytt-objekt" className="card p-5">
          <h2 id="nytt-objekt" className="font-semibold text-stone-900">Nytt objekt eller lägenhet</h2>
          <p className="mb-4 mt-1 text-sm text-stone-600">
            Objektet kopplas alltid till vald fastighet. Hyresgäster visas först när ett aktivt avtal har kopplats till objektet.
          </p>
          {properties.length === 0 ? (
            <p className="text-sm text-stone-500">Skapa först en fastighet.</p>
          ) : (
            <ActionForm action={createUnitAction} submitLabel="Skapa objekt">
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="propertyId" className="label">Fastighet</label>
                  <select id="propertyId" name="propertyId" required defaultValue={selectedProperty?.id ?? ""} className="input">
                    <option value="">Välj fastighet …</option>
                    {properties.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="unitNumber" className="label">Objektsnummer</label>
                  <input id="unitNumber" name="unitNumber" required className="input" placeholder="T.ex. 1101" />
                </div>
                <div>
                  <label htmlFor="apartmentNumber" className="label">Lägenhetsnummer</label>
                  <input id="apartmentNumber" name="apartmentNumber" className="input" placeholder="T.ex. 1201" />
                </div>
                <div>
                  <label htmlFor="type" className="label">Objektstyp</label>
                  <select id="type" name="type" required className="input">
                    <option value="APARTMENT">Hyreslägenhet</option>
                    <option value="APARTMENT_SALE">Bostad till salu</option>
                    <option value="COMMERCIAL">Lokal</option>
                    <option value="OFFICE">Kontor</option>
                    <option value="RETAIL">Butik</option>
                    <option value="WAREHOUSE">Lager</option>
                    <option value="GARAGE">Garage</option>
                    <option value="PARKING">Parkeringsplats</option>
                    <option value="STORAGE">Förråd</option>
                    <option value="STUDENT">Studentbostad</option>
                    <option value="SHORT_TERM">Korttidsboende</option>
                    <option value="LAND">Mark</option>
                    <option value="PROPERTY_SALE">Fastighet till salu</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="address" className="label">Adress</label>
                  <input id="address" name="address" required className="input" />
                </div>
                <div>
                  <label htmlFor="city" className="label">Ort</label>
                  <input id="city" name="city" required className="input" />
                </div>
                <div>
                  <label htmlFor="area" className="label">Område</label>
                  <input id="area" name="area" className="input" />
                </div>
                <div>
                  <label htmlFor="floorLevel" className="label">Våning</label>
                  <input id="floorLevel" name="floorLevel" type="number" className="input" />
                </div>
                <div>
                  <label htmlFor="rooms" className="label">Antal rum</label>
                  <input id="rooms" name="rooms" type="number" step="0.5" className="input" />
                </div>
                <div>
                  <label htmlFor="livingArea" className="label">Boyta (m²)</label>
                  <input id="livingArea" name="livingArea" type="number" step="0.1" className="input" />
                </div>
                <div>
                  <label htmlFor="rent" className="label">Hyra (kr/mån)</label>
                  <input id="rent" name="rent" type="number" className="input" />
                </div>
                <div>
                  <label htmlFor="price" className="label">Pris (kr)</label>
                  <input id="price" name="price" type="number" className="input" />
                </div>
                <div>
                  <label htmlFor="noticePeriodMonths" className="label">Uppsägningstid (mån)</label>
                  <input id="noticePeriodMonths" name="noticePeriodMonths" type="number" defaultValue={3} className="input" />
                </div>
              </div>
              <fieldset className="mt-2">
                <legend className="label">Egenskaper</legend>
                <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-stone-700">
                  {[
                    ["hasElevator", "Hiss"], ["hasBalcony", "Balkong"], ["hasPatio", "Uteplats"],
                    ["hasStorage", "Förråd"], ["hasParking", "Parkering"], ["furnished", "Möblerad"],
                    ["accessible", "Tillgänglighetsanpassad"], ["petsAllowed", "Husdjur ok"],
                  ].map(([name, label]) => (
                    <label key={name} className="flex items-center gap-1.5">
                      <input type="checkbox" name={name} value="1" className="h-4 w-4 rounded border-stone-300 text-brand-700" />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div>
                <label htmlFor="description" className="label">Beskrivning</label>
                <textarea id="description" name="description" rows={3} className="input" />
              </div>
            </ActionForm>
          )}
        </section>
      )}
    </div>
  );
}
