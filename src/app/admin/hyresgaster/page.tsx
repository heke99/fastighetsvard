import { QueryForm } from "@/components/QueryForm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getPersonRoleLabels, hasPermission } from "@/lib/permissions";
import { invitationPresentation } from "@/lib/invitation-status";
import { AdminPagination, parseAdminPage, parseAdminPageSize } from "@/components/admin/AdminPagination";
import { listAdminPersons } from "@/lib/repositories/admin-records";

export const metadata = { title: "Admin – Hyresgäster & personer" };

export default async function AdminTenantsPage({
  searchParams,
}: {
  searchParams: Promise<{ sidstorlek?: string | string[]; q?: string | string[]; sida?: string | string[]; skyddade?: string }>;
}) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId || !hasPermission(user.permissions, "persons", "read")) {
    redirect("/admin");
  }
  const { q: search, sida, skyddade } = await searchParams;
  const q = typeof search === "string" ? search.trim() : undefined;
  const pageSize = parseAdminPageSize((await searchParams).sidstorlek);
  const page = parseAdminPage(sida, pageSize);

  const canViewProtected = user.roleSlugs.includes("superadmin");
  const protectedOnly = canViewProtected && skyddade === "1";
  const { persons: listedPersons, total } = await listAdminPersons(
    user.organizationId, q, (page - 1) * pageSize, pageSize, protectedOnly,
  );

  // Do not render a protected identity outside the explicit protected-person workspace.
  const persons = listedPersons.filter(person => protectedOnly ? person.protectedIdentity === true : person.protectedIdentity !== true);

  const canImport = hasPermission(user.permissions, "imports", "create");
  const canCreateTenant = hasPermission(user.permissions, "contracts", "create");

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-stone-900">Hyresgäster & personer</h1>
        <div className="flex flex-wrap gap-2">
          {canViewProtected && (
            <Link href={protectedOnly ? "/admin/hyresgaster" : "/admin/hyresgaster?skyddade=1"} className="btn-secondary">
              {protectedOnly ? "Alla övriga personer" : "Skyddade personer"}
            </Link>
          )}
          {canViewProtected && <Link href="/admin/hyresgaster/gallring" className="btn-secondary">Gallringsöversyn</Link>}
          {canImport && <Link href="/admin/hyresgaster/import" className="btn-secondary">CSV-import</Link>}
          {canCreateTenant && <Link href="/admin/hyresgaster/ny" className="btn-primary">Lägg till befintlig hyresgäst</Link>}
        </div>
      </header>

      <QueryForm className="flex max-w-md gap-2"><input type="hidden" name="sidstorlek" value={pageSize} />
        {protectedOnly && <input type="hidden" name="skyddade" value="1" />}
        <label htmlFor="q" className="sr-only">Sök person</label>
        <input id="q" name="q" type="search" defaultValue={q ?? ""} placeholder="Sök namn eller e-post …" className="input" />
        <button type="submit" className="btn-secondary">Sök</button>
      </QueryForm>

      <div className="card overflow-x-auto">
        <table className="admin-responsive-table w-full min-w-[860px] text-sm">
          <caption className="sr-only">Personer</caption>
          <thead>
            <tr className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
              <th scope="col" className="px-4 py-3">Namn</th>
              <th scope="col" className="px-4 py-3">E-post</th>
              <th scope="col" className="px-4 py-3">Personroll</th>
              <th scope="col" className="px-4 py-3">Personalroll</th>
              <th scope="col" className="px-4 py-3">Aktivt boende</th>
              <th scope="col" className="px-4 py-3">Externt kund-ID</th>
              <th scope="col" className="px-4 py-3">Mina sidor</th>
              <th scope="col" className="px-4 py-3">Anteckningar</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {persons.length === 0 && (
              <tr><td colSpan={8} className="px-4 py-8 text-center text-stone-500">
                Inga personer hittades. Justera sökningen eller lägg till en hyresgäst.
              </td></tr>
            )}
            {persons.map((p) => { const invitation=invitationPresentation(p.invitations[0]); return (
              <tr key={p.id} className="align-top hover:bg-stone-50">
                <td data-label="Namn" className="px-4 py-3 font-medium text-stone-900">
                  <Link href={`/admin/hyresgaster/${p.id}`} className="inline-flex min-h-11 w-full items-center text-brand-700 underline">{p.firstName} {p.lastName}</Link>
                  {p.protectedIdentity && <span className="badge ml-2 bg-red-100 text-red-800">Skyddad</span>}
                </td>
                <td data-label="E-post" className="px-4 py-3">{p.email ?? "–"}</td>
                <td data-label="Personroll" className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    {getPersonRoleLabels(p.roles.map((r) => r.role)).map((role) => (
                      <span key={role} className="badge bg-stone-100 text-stone-700">{role}</span>
                    ))}
                    {p.roles.length === 0 && <span className="text-xs text-stone-600">Ingen registrerad</span>}
                  </div>
                </td>
                <td data-label="Personalroll" className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    {(p.user?.staffRoles ?? []).map((staffRole) => (
                      <span key={staffRole.id} className="badge bg-brand-50 text-brand-800">
                        {staffRole.role?.name ?? "Borttagen roll"}
                      </span>
                    ))}
                    {(p.user?.staffRoles ?? []).length === 0 && <span className="text-xs text-stone-600">–</span>}
                  </div>
                </td>
                <td data-label="Aktivt boende" className="px-4 py-3">
                  {p.contractParties.map((cp) => cp.contract.unit.address).join(", ") || "–"}
                </td>
                <td data-label="Externt kund-ID" className="px-4 py-3">
                  {p.externalReferences.map((r) => `${r.externalSystem}:${r.externalId}`).join(", ") || "–"}
                </td>
                <td data-label="Mina sidor" className="px-4 py-3">
                  {p.user ? (
                    <span className={`badge ${p.user.isActive ? "bg-brand-100 text-brand-800" : "bg-red-100 text-red-800"}`}>
                      {p.user.isActive ? "Aktivt konto" : "Avstängt konto"}
                    </span>
                  ) : (
                    <div className="space-y-2">
                      {invitation.label && <p className="text-sm text-stone-600">{invitation.label}</p>}
                      <Link className="btn-secondary" href={`/admin/hyresgaster/${p.id}#konto`}>Hantera konto</Link>
                    </div>
                  )}
                </td>
                <td data-label="Personkort" className="px-4 py-3">
                  <Link className="btn-secondary" href={`/admin/hyresgaster/${p.id}#anteckningar`}>Öppna personkort</Link>
                </td>
              </tr>
            ); })}
          </tbody>
        </table>
      </div>
      <AdminPagination page={page} pageSize={pageSize} total={total} query={{ ...(q ? { q } : {}), ...(protectedOnly ? { skyddade: "1" } : {}) }} />
    </div>
  );
}
