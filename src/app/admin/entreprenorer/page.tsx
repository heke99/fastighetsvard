import { QueryForm } from "@/components/QueryForm";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { ActionForm } from "@/components/admin/ActionForm";
import { AdminPagination, parseAdminPage, parseAdminPageSize } from "@/components/admin/AdminPagination";
import { addSupplierPortalAccountAction, createSupplierAction } from "../actions";
import { listSupplierWorkspace } from "@/lib/repositories/work-order-workspace";
import { workspaceRecordId } from "@/lib/work-order-workspace";

export const metadata = { title: "Admin – Entreprenörer" };

export default async function AdminSuppliersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId || !hasPermission(user.permissions, "suppliers", "read")) redirect("/admin");
  const params = await searchParams;
  const pageSize = parseAdminPageSize(params.sidstorlek);
  const page = parseAdminPage(params.sida, pageSize);
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 120) : "";
  const active = params.status === "active" || params.status === "inactive" ? params.status : "all";
  const id = params.entreprenor ? workspaceRecordId(params.entreprenor) ? params.entreprenor : notFound() : undefined;
  const canCreate = hasPermission(user.permissions, "suppliers", "create");
  const canAddAccount = hasPermission(user.permissions, "suppliers", "update");
  const canReadWorkOrders = hasPermission(user.permissions, "workorders", "read");
  const creating = params.vy === "ny" && canCreate;
  const { items: suppliers, total } = creating ? { items: [], total: 0 } : await listSupplierWorkspace(id ? "" : search, id ? "all" : active, id ? 1 : page, id, pageSize);
  if (id && !suppliers.length) notFound();
  const query = { sidstorlek: String(pageSize), status: active, ...(search ? { q: search } : {}) };
  const listHref = `/admin/entreprenorer?${new URLSearchParams({ ...query, sida: String(page) })}`;
  return <div className="space-y-6">
    <header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">{creating ? "Ny entreprenör" : id ? "Entreprenör" : "Entreprenörer"}</h1>{creating || id ? <Link href={listHref} className="btn-secondary">Till entreprenörslistan</Link> : canCreate && <Link href="/admin/entreprenorer?vy=ny" className="btn-primary">Ny entreprenör</Link>}</header>
    {!creating && !id && <><QueryForm className="card flex flex-wrap items-end gap-3 p-4"><input type="hidden" name="sidstorlek" value={pageSize}/><div className="min-w-0 w-full sm:w-auto sm:min-w-48 sm:flex-1"><label htmlFor="supplier-search" className="label">Sök företagsnamn</label><input id="supplier-search" name="q" type="search" maxLength={120} className="input" defaultValue={search} /></div><div><label htmlFor="supplier-state" className="label">Status</label><select id="supplier-state" name="status" defaultValue={active} className="input"><option value="all">Alla</option><option value="active">Aktiva</option><option value="inactive">Inaktiva</option></select></div><button className="btn-primary" type="submit">Sök</button><Link href="/admin/entreprenorer" className="btn-secondary">Rensa</Link></QueryForm><p className="text-sm text-stone-600">{total} entreprenörer i urvalet.</p></>}
    {!creating && !suppliers.length && <div className="card space-y-3 p-8 text-center"><p>{page > 1 ? "Inga entreprenörer finns på den här sidan." : search || active !== "all" ? "Inga entreprenörer matchar filtret." : "Inga entreprenörer har lagts till."}</p>{page > 1 ? <Link href={`/admin/entreprenorer?${new URLSearchParams(query)}`} className="btn-secondary">Till första sidan</Link> : search || active !== "all" ? <Link href="/admin/entreprenorer" className="btn-secondary">Visa alla entreprenörer</Link> : canCreate && <Link href="/admin/entreprenorer?vy=ny" className="btn-primary">Lägg till första entreprenören</Link>}</div>}
    <ul className="space-y-3">{suppliers.map(supplier => <li key={supplier.id} className="card space-y-3 p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">{id ? supplier.name : <Link href={`/admin/entreprenorer?${new URLSearchParams({ ...query, sida: String(page), entreprenor: supplier.id })}`} className="inline-flex min-h-11 items-center text-brand-800 underline">{supplier.name}</Link>}</h2><p className="text-sm text-stone-600">{supplier.specialty ?? "Specialitet inte angiven"}</p></div><span className={`badge ${supplier.isActive ? "bg-brand-100 text-brand-800" : "bg-stone-100 text-stone-600"}`}>{supplier.isActive ? "Aktiv" : "Inaktiv"}</span></div>
      <dl className="grid gap-3 text-sm sm:grid-cols-2"><div><dt className="font-semibold">Kontakt</dt><dd className="flex flex-wrap gap-x-4">{supplier.email && <a href={`mailto:${supplier.email}`} className="inline-flex min-h-11 items-center break-all text-brand-700 underline">{supplier.email}</a>}{supplier.phone && <a href={`tel:${supplier.phone}`} className="inline-flex min-h-11 items-center text-brand-700 underline">{supplier.phone}</a>}{!supplier.email && !supplier.phone && "Kontaktuppgifter saknas"}</dd></div><div><dt className="font-semibold">Arbetsorder</dt><dd>{canReadWorkOrders ? <Link href={`/admin/arbetsorder?status=all&entreprenor=${encodeURIComponent(supplier.id)}`} className="inline-flex min-h-11 items-center text-brand-700 underline">{supplier.orderCount} arbetsorder – öppna</Link> : supplier.orderCount}</dd></div>{id && supplier.orgNumber && <div><dt className="font-semibold">Organisationsnummer</dt><dd>{supplier.orgNumber}</dd></div>}</dl>
      {id && <section className="space-y-3 border-t border-stone-200 pt-4"><h3 className="font-semibold">Portalkonton</h3>{supplier.users.length ? <ul>{supplier.users.map((account: { id: string; email: string; isActive: boolean }) => <li key={account.id} className="py-2 text-sm">{account.email}{!account.isActive && <span className="ml-2 badge bg-stone-100 text-stone-600">Inaktivt konto</span>}</li>)}</ul> : <p className="text-sm text-stone-600">Inget portalkonto har skapats.</p>}{canAddAccount && supplier.isActive && supplier.users.length === 0 && <ActionForm action={addSupplierPortalAccountAction} submitLabel="Skicka inbjudan" className="space-y-3"><input type="hidden" name="supplierId" value={supplier.id} /><label className="label" htmlFor={`portal-email-${supplier.id}`}>Inloggnings-e-post</label><input className="input" id={`portal-email-${supplier.id}`} name="email" type="email" required defaultValue={supplier.email ?? ""} /><p className="text-sm text-stone-600">Kontot får bara tillgång till uppdrag tilldelade detta företag. Mottagaren väljer själv lösenord.</p></ActionForm>}</section>}
    </li>)}</ul>
    {!creating && !id && <AdminPagination pageSize={pageSize} page={page} total={total} query={query} />}
      {creating && (
        <section aria-labelledby="ny-entreprenor" className="card p-5">
          <h2 id="ny-entreprenor" className="mb-4 font-semibold text-stone-900">Ny entreprenör</h2>
          <ActionForm action={createSupplierAction} submitLabel="Skapa entreprenör">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="name" className="label">Företagsnamn</label>
                <input id="name" name="name" required className="input" />
              </div>
              <div>
                <label htmlFor="orgNumber" className="label">Organisationsnummer</label>
                <input id="orgNumber" name="orgNumber" className="input" />
              </div>
              <div>
                <label htmlFor="email" className="label">E-post</label>
                <input id="email" name="email" type="email" className="input" />
              </div>
              <div>
                <label htmlFor="phone" className="label">Telefon</label>
                <input id="phone" name="phone" type="tel" className="input" />
              </div>
              <div>
                <label htmlFor="specialty" className="label">Specialitet</label>
                <input id="specialty" name="specialty" className="input" placeholder="El, VVS, bygg …" />
              </div>
            </div>
            <fieldset className="rounded-lg border border-stone-200 p-4">
              <legend className="px-1 text-sm font-semibold text-stone-700">
                Skapa portalkonto (valfritt)
              </legend>
              <p className="mb-3 text-xs text-stone-500">
                Entreprenören ser endast sina egna tilldelade arbetsorder i portalen och väljer lösenord via aktiveringsmejl.
              </p>
              <div>
                <label htmlFor="contractorEmail" className="label">Inloggnings-e-post</label>
                <input id="contractorEmail" name="contractorEmail" type="email" className="input" />
              </div>
            </fieldset>
          </ActionForm>
        </section>
      )}
  </div>;
}
