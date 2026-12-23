import { contactImportAllowed } from "@/lib/import-switches";
import { RentalOccupancy } from "@/components/admin/RentalOccupancy";
import { getRentalOccupancy } from "@/lib/repositories/rental-occupancy";
import { QueryForm } from "@/components/QueryForm";
import { AdminPagination, parseAdminPage, parseAdminPageSize } from "@/components/admin/AdminPagination";
import { AdminEditDetails, EditTextField } from "@/components/admin/AdminEditDetails";
import { updatePropertyAction } from "../listing-edit-actions";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission, propertyScopeForPermission, propertyScopeIncludes } from "@/lib/permissions";
import { PropertyCreationForm } from "@/components/admin/PropertyCreationForm";
import { DangerActionForm } from "@/components/admin/DangerActionForm";
import { NotesPanel } from "@/components/admin/NotesPanel";
import { deletePropertyAction } from "../actions";
import { createAdminClient } from "@/lib/supabase/admin";
import { listAdminProperties } from "@/lib/repositories/admin-records";
import { listNotesPage } from "@/lib/repositories/notes";
import { PropertyPhotoInput } from "@/components/admin/PropertyPhotoForm";

export const metadata = { title: "Admin – Fastigheter" };

function PropertyConstructionYearField({ id, value }: { id: string; value?: number | null }) {
  return (
    <div>
      <label htmlFor={id} className="label">Byggnadsår</label>
      <input id={id} name="yearBuilt" type="number" step="1" defaultValue={value ?? ""} className="input" />
    </div>
  );
}

export default async function AdminPropertiesPage({ searchParams }: { searchParams: Promise<{ sidstorlek?: string | string[]; raderad?: string | string[]; sida?: string | string[]; vy?: string | string[]; q?: string | string[]; fastighet?: string | string[]; anteckningssida?: string | string[] }> }) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId || !hasPermission(user.permissions, "properties", "read")) {
    redirect("/admin");
  }

  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 120) : "";
  const detailId = typeof params.fastighet === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(params.fastighet) ? params.fastighet : undefined;
  if (params.fastighet && !detailId) redirect("/admin/fastigheter");
  const pageSize = parseAdminPageSize((await searchParams).sidstorlek);
  const page = parseAdminPage(params.sida, pageSize);
  const { items: properties, total } = await listAdminProperties(user.organizationId, detailId ? undefined : q, detailId, detailId ? 1 : page, pageSize);
  const awaitedNotesPage = (await searchParams).anteckningssida;
  const notePage = parseAdminPage(awaitedNotesPage, pageSize);
  const noteHistory = detailId && properties[0]?.id === detailId
    ? await listNotesPage({ organizationId: user.organizationId, entityType: "PROPERTY", entityId: detailId, page: notePage, pageSize })
    : { items: [], total: 0 };

  const canCreate = hasPermission(user.permissions, "properties", "create");
  const canUpdate = hasPermission(user.permissions, "properties", "update");
  const canDelete = hasPermission(user.permissions, "properties", "delete");
  const creating = !detailId && params.vy === "ny" && canCreate;
  const selected = detailId ? properties[0] : undefined;
  if (detailId && !selected) notFound();
  const occupancy = selected ? await getRentalOccupancy(selected.id).then(
    summary => ({ summary, unavailable: false }),
    () => ({ summary: null, unavailable: true }),
  ) : null;
  const listHref = `/admin/fastigheter?${new URLSearchParams({ ...(q ? { q } : {}), sida: String(page), sidstorlek: String(pageSize) })}`;
  const listingScope = propertyScopeForPermission(user, "listings", "read");
  const canCreateUnit = hasPermission(user.permissions, "units", "read") && hasPermission(user.permissions, "units", "create");

  function renderPropertyActions(p: (typeof properties)[number]) {
    return (                  <div className="space-y-3">{canCreateUnit && <Link href={`/admin/objekt?vy=ny&fastighet=${encodeURIComponent(p.id)}`} className="btn-secondary">Nytt objekt</Link>}
                    {canUpdate && (
                      <AdminEditDetails key={p.updatedAt} id={p.id} updatedAt={p.updatedAt} action={updatePropertyAction} propertyPhoto>
                        <EditTextField id={`name-${p.id}`} name="name" label="Namn" value={p.name} required={Boolean(p.name.trim())} />
                        <EditTextField id={`address-${p.id}`} name="address" label="Adress" value={p.address} required={Boolean(p.address.trim())} />
                        <EditTextField id={`postal-code-${p.id}`} name="postalCode" label="Postnummer" value={p.postalCode} />
                        <EditTextField id={`city-${p.id}`} name="city" label="Ort" value={p.city} required={Boolean(p.city.trim())} />
                        <EditTextField id={`municipality-${p.id}`} name="municipality" label="Kommun" value={p.municipality} />
                        <EditTextField id={`designation-${p.id}`} name="designation" label="Fastighetsbeteckning" value={p.designation} />
                        <PropertyConstructionYearField id={`year-${p.id}`} value={p.yearBuilt} />
                        <EditTextField id={`energy-class-${p.id}`} name="energyClass" label="Energiklass" value={p.energyClass} />
                        <EditTextField id={`emergency-phone-${p.id}`} name="emergencyPhone" label="Akutnummer" value={p.emergencyPhone} />
                        <label className="block">
                          <span className="label">Ladda upp fastighetsfoto</span>
                          <PropertyPhotoInput propertyId={p.id} />
                        </label>
                        <p id={`photo-help-${p.id}`} className="text-xs text-stone-600">Högst 15 MB. Bilder över 4 MB förminskas före uppladdning. HEIC stöds när webbläsaren kan läsa formatet.</p>
                        <EditTextField id={`photo-${p.id}`} name="photoUrl" label="Befintligt foto eller HTTPS-adress" value={p.photoUrl} />
                        <label className="flex min-h-11 items-center gap-2 text-sm">
                          <input type="checkbox" name="publiclyListed" value="1" defaultChecked={p.publiclyListed} />
                          Visa i den publika fastighetskatalogen
                        </label>
                      </AdminEditDetails>
                    )}
                    <details open={Boolean((awaitedNotesPage))}>
                      <summary className="cursor-pointer text-xs font-semibold text-brand-700">
                        Anteckningar ({noteHistory.total})
                      </summary>
                      <div className="mt-2 min-w-0">
                        <NotesPanel
                          entityType="PROPERTY"
                          entityId={p.id}
                          notes={noteHistory.items}
                          canWrite={canUpdate}
                        />
                          <AdminPagination page={notePage} total={noteHistory.total} pageSize={pageSize} parameter="anteckningssida" query={{ ...(q ? { q } : {}), sida: String(page), sidstorlek: String(pageSize), fastighet: p.id }} />
                      </div>
                    </details>
                    {canDelete && (
                      <DangerActionForm
                        action={deletePropertyAction}
                        label="Radera"
                        confirmTitle={`Radera fastigheten ${p.name}?`}
                        confirmDescription="Fastigheten kan bara raderas när den saknar objekt, byggnader och felanmälningar. Åtgärden går inte att ångra."
                        fields={{ propertyId: p.id }}
                      />
                    )}
                  </div>);
  }
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold text-stone-900">{detailId ? "Fastighetsöversikt" : creating ? "Ny fastighet" : "Fastigheter"}</h1>{creating || detailId ? <Link href={listHref} className="btn-secondary">Till fastigheter</Link> : canCreate && <Link href="/admin/fastigheter?vy=ny" className="btn-primary">Ny fastighet</Link>}</header>

      {!detailId && !creating && params.raderad === "1" && <p role="status" className="rounded-lg bg-brand-50 p-3 text-sm text-brand-900">Fastigheten raderades.</p>}
      {!creating && !detailId && <>
      <QueryForm className="card flex flex-wrap items-end gap-3 p-4"><input type="hidden" name="sidstorlek" value={pageSize} /><div className="flex-1"><label htmlFor="q" className="label">Sök fastighetsnamn</label><input id="q" name="q" type="search" maxLength={120} defaultValue={q} className="input" /></div><button type="submit" className="btn-primary">Sök</button><Link href="/admin/fastigheter" className="btn-secondary">Rensa</Link></QueryForm>
      <p className="text-sm text-stone-600">{total} fastigheter i urvalet.</p>
      <div className="card overflow-x-auto">
        <table role="table" className="admin-responsive-table w-full min-w-[640px] text-sm">
          <caption className="sr-only">Fastigheter</caption>
          <thead role="rowgroup">
            <tr role="row" className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
              <th role="columnheader" scope="col" className="px-4 py-3">Namn</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Beteckning</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Adress</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Ort</th>
              <th role="columnheader" scope="col" className="px-4 py-3 text-right">Objekt</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Status</th>
              <th role="columnheader" scope="col" className="px-4 py-3">Åtgärder</th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="divide-y divide-stone-100">
            {properties.length === 0 && (
              <tr role="row"><td role="cell" colSpan={7} className="px-4 py-8 text-center text-stone-500">
                Inga fastigheter ännu.{canCreate ? " Välj Ny fastighet för att börja." : ""}
              </td></tr>
            )}
            {properties.map((p) => (
              <tr role="row" key={p.id} className="align-top hover:bg-stone-50">
                <td role="cell" data-label="Namn" className="px-4 py-3 font-medium text-stone-900">{p.name}</td>
                <td role="cell" data-label="Beteckning" className="px-4 py-3">{p.designation ?? "–"}</td>
                <td role="cell" data-label="Adress" className="px-4 py-3">{p.address}</td>
                <td role="cell" data-label="Ort" className="px-4 py-3">{p.city}</td>
                <td role="cell" data-label="Objekt" className="px-4 py-3 text-right">{hasPermission(user.permissions, "units", "read") ? <Link href={`/admin/objekt?fastighet=${encodeURIComponent(p.id)}`} className="inline-flex min-h-11 items-center text-brand-700 underline">{p._count.units} objekt</Link> : p._count.units}</td>
                <td role="cell" data-label="Status" className="px-4 py-3">
                  <span className="badge bg-brand-50 text-brand-800">{p.status === "ACTIVE" ? "Aktiv" : p.status}</span>
                  <p className="mt-1 text-xs text-stone-600">{p.publiclyListed ? "Publik katalog" : "Intern"}</p>
                </td>
                <td role="cell" data-label="Åtgärder" className="px-4 py-3">
                  <Link href={`/admin/fastigheter?${new URLSearchParams({ ...(q ? { q } : {}), sida: String(page), sidstorlek: String(pageSize), fastighet: p.id })}`} className="btn-secondary">Öppna fastighet</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div><AdminPagination page={page} pageSize={pageSize} total={total} query={q ? { q } : {}} /></>}

      {detailId && (selected ? <article className="card space-y-5 p-5">
        <div><h2 className="text-xl font-semibold break-words">{selected.name}</h2><p className="text-sm text-stone-600">{selected.address}, {selected.city}</p><p className="text-sm text-stone-600">Fastighetsbeteckning: {selected.designation ?? "–"}</p></div>
        {selected.photoUrl && <img src={selected.photoUrl} alt={selected.name} width={960} height={480} className="max-h-72 w-full rounded-xl object-cover" />}
        <div className="grid gap-3 sm:grid-cols-2"><div className="rounded-lg bg-stone-50 p-3"><p className="text-sm">Objekt</p><p className="text-2xl font-bold">{selected._count.units}</p></div><div className="rounded-lg bg-stone-50 p-3"><p className="text-sm">Byggnader</p><p className="text-2xl font-bold">{selected._count.buildings}</p></div></div>
        <div className="flex flex-wrap gap-2">
          {!user.supplierId && contactImportAllowed(user.permissions) && <Link className="btn-secondary" href={`/admin/hyresgaster/import/kontakter?fastighet=${encodeURIComponent(selected.id)}`}>Importera kunder via CSV</Link>}
          {hasPermission(user.permissions, "units", "read") && <Link href={`/admin/objekt?fastighet=${encodeURIComponent(selected.id)}`} className="btn-primary">Visa objekt</Link>}
          {propertyScopeIncludes(listingScope, selected.id) && <Link href={`/admin/annonser?fastighet=${encodeURIComponent(selected.id)}`} className="btn-secondary">Visa annonser</Link>}
          {hasPermission(user.permissions, "maintenance", "read") && <Link href={`/admin/felanmalan?fastighet=${encodeURIComponent(selected.id)}`} className="btn-secondary">Visa felanmälningar</Link>}
        </div>
        {!user.supplierId && hasPermission(user.permissions, "persons", "read") &&
          <PropertyResidents organizationId={user.organizationId} propertyId={selected.id} />}
        {occupancy?.summary && <RentalOccupancy summary={occupancy.summary} />}
        {occupancy?.unavailable && (
          <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            Avtalsbeläggningen är tillfälligt otillgänglig. Ladda om sidan för att hämta den igen.
          </p>
        )}
        {renderPropertyActions(selected)}
      </article> : <div className="card p-6">Fastigheten kunde inte hittas.</div>)}
      {creating && (
        <section aria-labelledby="ny-fastighet" className="card p-5">
          <h2 id="ny-fastighet" className="mb-4 font-semibold text-stone-900">Ny fastighet</h2>
          <PropertyCreationForm scope={`${user.organizationId}:${user.id}`}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="name" className="label">Namn</label>
                <input id="name" name="name" required className="input" />
              </div>
              <div>
                <label htmlFor="designation" className="label">Fastighetsbeteckning</label>
                <input id="designation" name="designation" className="input" placeholder="T.ex. Eken 3" />
              </div>
              <div>
                <label htmlFor="address" className="label">Adress</label>
                <input id="address" name="address" required className="input" />
              </div>
              <div>
                <label htmlFor="postalCode" className="label">Postnummer</label>
                <input id="postalCode" name="postalCode" className="input" />
              </div>
              <div>
                <label htmlFor="city" className="label">Ort</label>
                <input id="city" name="city" required className="input" />
              </div>
              <div>
                <label htmlFor="municipality" className="label">Kommun</label>
                <input id="municipality" name="municipality" className="input" />
              </div>
              <PropertyConstructionYearField id="yearBuilt" />
              <div>
                <label htmlFor="energyClass" className="label">Energiklass</label>
                <input id="energyClass" name="energyClass" className="input" placeholder="A–G" />
              </div>
              <div>
                <label htmlFor="emergencyPhone" className="label">Akutnummer</label>
                <input id="emergencyPhone" name="emergencyPhone" className="input" />
              </div>
            </div>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" name="publiclyListed" value="1" />
              Visa i den publika fastighetskatalogen
            </label>
          </PropertyCreationForm>
        </section>
      )}
    </div>
  );
}

async function PropertyResidents({ organizationId, propertyId }: { organizationId: string; propertyId: string }) {
  const { data, error, count } = await createAdminClient().from("admin_property_contacts")
    .select("id,firstName,lastName,source", {count:"exact"})
    .eq("organizationId", organizationId).eq("propertyId", propertyId)
    .order("lastName").order("firstName").order("id").limit(50);
  const href = "/admin/hyresgaster?fastighet=" + encodeURIComponent(propertyId);
  return <section className="space-y-3 rounded-xl border p-4">
    <h3 className="text-lg font-semibold">Hyresgäster och kontakter {count != null && "· " + count}</h3>
    {error ? <p role="alert">Kunde inte läsa kontakterna.</p> : !data?.length ?
      <p>Inga aktiva hyresgäster eller matchade fakturaadresser.</p> :
      <ul className="divide-y">{data.map(p => <li className="flex flex-wrap items-center justify-between gap-2 py-2" key={p.id}>
        <Link className="min-w-11 inline-flex min-h-11 max-w-full items-center text-brand-700 underline" href={"/admin/hyresgaster/" + encodeURIComponent(p.id)}>{p.firstName} {p.lastName}</Link>
        <span className="text-sm">{p.source === "contract" ? "Aktivt avtal" : p.source === "assigned" ? "Vald fastighet · kontakt" : "Fakturaadress · ej bekräftat boende"}</span>
      </li>)}</ul>}
    <Link className="btn-secondary" href={href}>Visa alla i Hyresgäster</Link>
  </section>;
}
