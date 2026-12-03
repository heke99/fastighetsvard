import { QueryForm } from "@/components/QueryForm";
import { staffPropertyLabels } from "@/lib/repositories/staff-invitations";
import { resendStaffActivationAction } from "./invitation-actions";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { canAssignStaffRole, getPersonRoleLabels, hasPermission } from "@/lib/permissions";
import { ActionForm } from "@/components/admin/ActionForm";
import { AdminPagination, parseAdminPage, parseAdminPageSize } from "@/components/admin/AdminPagination";
import { RoleSelect } from "@/components/admin/RoleSelect";
import { RolePermissionPicker } from "@/components/admin/RolePermissionPicker";
import { createStaffUserAction, createRoleAction } from "../actions";
import { StaffRoleChangeForm } from "./StaffRoleChangeForm";
import { updateStaffAccessAction } from "./staff-access-actions";
import { listAdminUsersAndRoles } from "@/lib/repositories/admin-records";
import { permissionLabel } from "@/lib/settings-navigation";
import { workspaceRecordId } from "@/lib/work-order-workspace";
import { formatViewingDateTime } from "@/lib/viewing-time";

export const metadata = { title: "Admin – Användare & roller" };

export default async function AdminUsersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId || !hasPermission(user.permissions, "users", "read")) redirect("/admin");
  const params = await searchParams;
  const pageSize = parseAdminPageSize(params.sidstorlek);
  const page = parseAdminPage(params.sida,pageSize);
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 120) : "";
  const active = params.status === "active" || params.status === "inactive" ? params.status : "all";
  const detailId = params.anvandare ? workspaceRecordId(params.anvandare) ? params.anvandare : notFound() : undefined;
  const canCreateUser = hasPermission(user.permissions, "users", "create");
  const canCreateRole = hasPermission(user.permissions, "roles", "create");
  const canAssignAdminRoles = user.roleSlugs.includes("superadmin");
  const canManageStaff = canAssignAdminRoles && hasPermission(user.permissions, "users", "update");
  const creating = params.vy === "ny" && canCreateUser;
  const creatingRole = params.vy === "ny-roll" && canCreateRole;
  const showRoles = params.vy === "roller";
  const { users, roles, total } = await listAdminUsersAndRoles(user.organizationId, { pageSize, page: detailId ? 1 : page, search: detailId ? undefined : search, userId: detailId, active: detailId ? "all" : active });
  if (detailId && !users.length) notFound();
  const propertyLabels = await staffPropertyLabels(user.organizationId, users.flatMap(account => account.userRoles.map((assignment: { propertyId?: string }) => assignment.propertyId).filter(Boolean)));
  const assignableRoles = roles.filter(role => canAssignStaffRole(user, {
    slug: String(role.slug),
    permissions: role.permissions.map((entry: { permission: string }) => entry.permission),
  }));
  const roleOptions = assignableRoles.map(role => ({ id: String(role.id), name: String(role.name), description: String(role.description ?? ""), permissions: role.permissions.map((entry: { permission: string }) => entry.permission) }));
  const query = { sidstorlek: String(pageSize), status: active, ...(search ? { q: search } : {}) };
  const listHref = `/admin/anvandare?${new URLSearchParams({ ...query, sida: String(page) })}`;

  return <div className="space-y-6">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">{creating ? "Ny personalanvändare" : creatingRole ? "Ny roll" : showRoles ? "Rollkatalog" : detailId ? "Användarens åtkomst" : "Användare & roller"}</h1><p className="mt-1 text-sm text-stone-600">Personalroller styr åtkomst. Personroller beskriver relationen till uthyrningen.</p></div><Link href="/admin/installningar" className="btn-secondary">Inställningar</Link></header>
    <nav className="flex flex-wrap gap-2" aria-label="Användare och roller"><Link href={listHref} aria-current={!creating && !creatingRole && !showRoles && !detailId ? "page" : undefined} className={!creating && !creatingRole && !showRoles && !detailId ? "btn-primary" : "btn-secondary"}>Användare</Link><Link href="/admin/anvandare?vy=roller" aria-current={showRoles ? "page" : undefined} className={showRoles ? "btn-primary" : "btn-secondary"}>Rollkatalog</Link>{canCreateUser && <Link href="/admin/anvandare?vy=ny" aria-current={creating ? "page" : undefined} className={creating ? "btn-primary" : "btn-secondary"}>Ny personalanvändare</Link>}{canCreateRole && <Link href="/admin/anvandare?vy=ny-roll" aria-current={creatingRole ? "page" : undefined} className={creatingRole ? "btn-primary" : "btn-secondary"}>Ny roll</Link>}</nav>

    {!creating && !creatingRole && !showRoles && <>
      {!detailId && <QueryForm className="card flex flex-wrap items-end gap-3 p-4"><input type="hidden" name="sidstorlek" value={pageSize} /><div className="min-w-0 w-full sm:w-auto sm:min-w-48 sm:flex-1"><label htmlFor="user-search" className="label">Sök e-postadress</label><input id="user-search" name="q" type="search" className="input" maxLength={120} defaultValue={search} /></div><div><label htmlFor="user-status" className="label">Kontostatus</label><select id="user-status" name="status" defaultValue={active} className="input"><option value="all">Alla konton</option><option value="active">Aktiva</option><option value="inactive">Inaktiva</option></select></div><button type="submit" className="btn-primary">Sök</button><Link href="/admin/anvandare" className="btn-secondary">Rensa</Link></QueryForm>}
      {!detailId && <p className="text-sm text-stone-600">{total} konton i urvalet. Skyddade e-postuppgifter är inte sökbara.</p>}
      {!users.length && <div className="card space-y-3 p-8 text-center"><p>{page > 1 ? "Inga konton finns på den här sidan." : search || active !== "all" ? "Inga konton matchar ditt urval." : "Inga användare hittades."}</p><Link href={page > 1 ? `/admin/anvandare?${new URLSearchParams(query)}` : "/admin/anvandare"} className="btn-secondary">{page > 1 ? "Till första sidan" : "Visa alla konton"}</Link></div>}
      <ul className="space-y-4">{users.map(account => {
        const name = account.person ? `${account.person.firstName} ${account.person.lastName}` : "Personkoppling saknas";
        const personRoles = getPersonRoleLabels((account.person?.roles ?? []).map((role: { role: string }) => role.role));
        const staffRoles = account.userRoles.filter((assignment: { role?: { slug?: string } }) => assignment.role?.slug && assignment.role.slug !== "contractor");
        const globalRoles = staffRoles.filter((assignment: { propertyId?: string | null }) => assignment.propertyId == null);
        const activationPending = !account.isActive && !account.emailVerifiedAt && !account.staffDeactivatedAt && staffRoles.length > 0;
        const canManageAccount = account.id !== user.id && !account.supplier && !account.staffDeactivatedAt && staffRoles.length > 0;
        return <li key={account.id} className="card space-y-4 p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">{detailId ? name : <Link href={`/admin/anvandare?${new URLSearchParams({ ...query, sida: String(page), anvandare: account.id })}`} className="inline-flex min-h-11 items-center text-brand-800 underline">{name}</Link>}{account.id === user.id && <span className="ml-2 badge bg-brand-50 text-brand-800">Du</span>}</h2><p className="break-all text-sm text-stone-600">{account.email}</p></div><span className={`badge ${account.isActive ? "bg-brand-100 text-brand-800" : "bg-red-100 text-red-800"}`}>{account.isActive ? "Aktiv" : account.staffDeactivatedAt ? "Avstängd" : activationPending ? "Inbjuden – väntar på aktivering" : "Ej aktiv"}</span></div>
          <dl className="grid gap-4 text-sm sm:grid-cols-2"><div><dt className="font-semibold">Personalroller</dt><dd><ul className="mt-1 space-y-2">{account.userRoles.length ? account.userRoles.map((assignment: { id: string; propertyId?: string; role?: { name: string; description?: string } }) => <li key={assignment.id}><span className="badge bg-brand-50 text-brand-800">{assignment.role?.name ?? "Borttagen roll"}</span><span className="ml-2 text-stone-600">{assignment.propertyId ? `Gäller fastigheten ${propertyLabels.get(assignment.propertyId) ?? "(inte tillgänglig)"}` : "Gäller alla fastigheter i organisationen, inom rollens behörigheter"}</span>{detailId && assignment.role?.description && <p className="mt-1 text-stone-600">{assignment.role.description}</p>}{detailId && assignment.propertyId && hasPermission(user.permissions, "properties", "read") && <Link href={`/admin/fastigheter?fastighet=${encodeURIComponent(assignment.propertyId)}`} className="inline-flex min-h-11 items-center text-brand-700 underline">Öppna {propertyLabels.get(assignment.propertyId) ?? "tilldelad fastighet"}</Link>}</li>) : <li>Ingen personalroll</li>}</ul></dd></div><div><dt className="font-semibold">Personroller</dt><dd>{personRoles.length ? personRoles.join(" · ") : "Ingen registrerad"}</dd></div><div><dt className="font-semibold">Senaste inloggning</dt><dd>{account.lastLoginAt ? formatViewingDateTime(account.lastLoginAt) : "Ingen inloggning registrerad"}</dd></div>{account.supplier && <div><dt className="font-semibold">Entreprenör</dt><dd>{account.supplier.name}</dd></div>}</dl>
          {detailId && canManageStaff && activationPending && <ActionForm action={resendStaffActivationAction} submitLabel="Skicka aktiveringslänk igen" submitClassName="btn-secondary"><input type="hidden" name="userId" value={account.id} /><p className="text-sm text-stone-600">Skicka en ny länk om den första har gått ut eller inte kommit fram. Kontots befintliga roller behålls.</p><label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name="confirm" value="yes" required className="mt-1 h-5 w-5" />Jag vill skicka en ny aktiveringslänk till det här kontot.</label></ActionForm>}
          {detailId && canManageStaff && canManageAccount && <section className="space-y-4 border-t border-stone-200 pt-4"><h3 className="font-semibold">Hantera åtkomst</h3>{globalRoles.length > 0 && <StaffRoleChangeForm userId={account.id} roles={roleOptions}
            defaultRole={globalRoles.length === 1 ? globalRoles[0].roleId : ""}
            propertyRoles={staffRoles.filter((assignment: { propertyId?: string }) => assignment.propertyId).map((assignment: { id: string; propertyId: string; role?: { name: string } }) => ({
              id: assignment.id, roleName: assignment.role?.name ?? "Fastighetsroll",
              propertyName: propertyLabels.get(assignment.propertyId) ?? "tilldelad fastighet",
            }))} />}<details className="rounded-lg border border-red-200 p-4"><summary className="min-h-11 cursor-pointer py-2 font-semibold text-red-800">Stäng av personalkontot</summary><ActionForm action={updateStaffAccessAction} submitLabel="Stäng av konto" submitClassName="btn-secondary" className="mt-3 space-y-3"><input type="hidden" name="userId" value={account.id} /><input type="hidden" name="operation" value="deactivate" /><p className="text-sm text-stone-700">Kontot förlorar åtkomst till FaddeBo. Befintlig verksamhetsdata sparas.</p><label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name="confirm" value="yes" required className="mt-1 h-5 w-5" />Jag bekräftar att kontots åtkomst ska stängas av.</label></ActionForm></details></section>}
        </li>;
      })}</ul>
      {!detailId && <AdminPagination page={page} total={total} query={query} pageSize={pageSize} />}
    </>}

    {creating && <section className="card max-w-3xl space-y-4 p-5" aria-labelledby="new-user-heading"><h2 id="new-user-heading" className="font-semibold">Bjud in personal</h2><p className="text-sm text-stone-600">Användaren får ett aktiveringsmejl och väljer lösenord själv. Entreprenörskonton skapas under Entreprenörer.</p>{roleOptions.length ? <ActionForm action={createStaffUserAction} submitLabel="Skapa och skicka aktiveringsmejl"><div className="grid gap-3 sm:grid-cols-2"><div><label htmlFor="firstName" className="label">Förnamn</label><input id="firstName" name="firstName" required maxLength={200} autoComplete="given-name" className="input" /></div><div><label htmlFor="lastName" className="label">Efternamn</label><input id="lastName" name="lastName" required maxLength={200} autoComplete="family-name" className="input" /></div></div><div><label htmlFor="email" className="label">E-post</label><input id="email" name="email" type="email" required maxLength={254} autoComplete="email" className="input" /></div><RoleSelect id="new-staff-role" roles={roleOptions} /></ActionForm> : <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Det finns ingen roll som du får tilldela. Kontakta en superadmin.</p>}</section>}

    {showRoles && <section aria-labelledby="roles-heading" className="space-y-4"><h2 id="roles-heading" className="text-lg font-semibold">{roles.length} roller</h2><ul className="grid gap-4 lg:grid-cols-2">{roles.map(role => <li key={role.id} className="card space-y-3 p-5"><div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold">{role.name}</h3><span className="badge bg-stone-100 text-stone-700">{role.isSystem || !role.organizationId ? "Systemroll" : "Egen roll"}</span></div><p className="text-sm text-stone-600">{role.description || "Ingen beskrivning angiven."}</p><details><summary className="min-h-11 cursor-pointer py-3 text-sm font-medium text-brand-800">Visa behörigheter ({role.permissions.length})</summary><ul className="space-y-1 text-sm text-stone-700">{role.permissions.map((entry: { permission: string }) => <li key={entry.permission}>{permissionLabel(entry.permission)}</li>)}</ul></details></li>)}</ul></section>}

    {creatingRole && <section className="card max-w-3xl space-y-4 p-5" aria-labelledby="new-role-heading"><h2 id="new-role-heading" className="font-semibold">Beskriv rollens ansvar</h2><ActionForm action={createRoleAction} submitLabel="Skapa roll"><div><label htmlFor="role-name" className="label">Rollnamn</label><input id="role-name" name="name" required maxLength={200} className="input" /></div><div><label htmlFor="role-description" className="label">Ansvarsbeskrivning</label><textarea id="role-description" name="description" required minLength={5} maxLength={2000} rows={3} className="input" /></div><RolePermissionPicker canGrantAll={canAssignAdminRoles} /></ActionForm></section>}
  </div>;
}
