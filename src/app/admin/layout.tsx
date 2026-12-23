import { QueryForm } from "@/components/QueryForm";
import { redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentUserSession, loginHrefForRequest } from "@/lib/auth";
import { searchableKinds } from "@/lib/admin-search";
import { getRoleDisplayNames } from "@/lib/permissions";
import { defaultDashboardForRoles, isStaffAccount } from "@/lib/role-routing";
import { Logo } from "@/components/Logo";
import { AdminBreadcrumbs } from "@/components/admin/AdminBreadcrumbs";
import { AdminNav } from "./AdminNav";
import { getAdminNavigationCounts } from "@/lib/repositories/admin-navigation";
import { adminWorkspace, workspaceLabels } from "@/lib/admin-workspace";
import { SessionUnavailable } from "@/components/ui/PageFeedback";

export const metadata = { title: "Administration" };
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { status, user } = await getCurrentUserSession();
  if (status === "unavailable") return <main className="p-5"><SessionUnavailable /></main>;
  if (!user) redirect(await loginHrefForRequest("/admin"));
  if (!isStaffAccount(user.roleSlugs)) redirect(defaultDashboardForRoles(user.roleSlugs));

  const pendingCounts = getAdminNavigationCounts().catch(() => {
    console.error("Navigation counts unavailable");
    return {};
  });
  const roleNames = getRoleDisplayNames(user.roleSlugs, user.roleNames);
  const canSearch = searchableKinds(user).length > 0;
  const personName = user.person
    ? `${user.person.firstName} ${user.person.lastName}`.trim()
    : user.email;

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#huvudinnehall" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-brand-700 focus:px-4 focus:py-3 focus:text-white">Hoppa till huvudinnehåll</a>
      <header id="admin-header" className="lg:sticky top-0 z-40 border-b border-stone-200 bg-white">
        <div className="flex min-h-14 flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Logo />
            <div className="min-w-0 border-l border-stone-200 pl-3">
              <p className="truncate text-sm font-semibold text-stone-900">{personName}</p>
              <div role="group" className="mt-1 flex flex-wrap gap-1" aria-label="Dina roller">
                {roleNames.map((roleName) => (
                  <span key={roleName} className="badge bg-brand-50 text-brand-800">
                    {roleName}
                  </span>
                ))}
              </div>
            </div>
          </div>
          {canSearch && <QueryForm action="/admin/sok" role="search" aria-label="Sök i administrationen" className="flex w-full items-center gap-2 sm:order-last sm:w-auto lg:order-none lg:max-w-sm lg:flex-1">
            <label htmlFor="admin-global-search" className="sr-only">Sök namn, adress eller nummer</label>
            <input id="admin-global-search" name="q" type="search" minLength={2} maxLength={120} required placeholder="Sök namn, adress, nummer …" className="input min-w-0" />
            <button type="submit" className="btn-secondary">Sök</button>
          </QueryForm>}
          <div className="flex items-center gap-3 text-sm">
            <Link href="/" className="inline-flex min-h-11 items-center font-medium text-stone-600 hover:text-brand-700">
              Till webbplatsen
            </Link>
            <form action="/api/auth/logout" method="POST">
              <button type="submit" className="min-h-11 font-medium text-red-700 hover:underline">
                Logga ut
              </button>
            </form>
          </div>
        </div>
      </header>
      <div className="flex flex-1 flex-col lg:flex-row">
        <AdminNav permissions={user.permissions} propertyPermissions={user.propertyPermissions} roleSlugs={user.roleSlugs} pendingCounts={pendingCounts} />
        <main id="huvudinnehall" className="min-w-0 flex-1 bg-stone-50 p-4 sm:p-6">
          <p className="mb-4 text-xs font-semibold uppercase tracking-wide text-stone-500">{workspaceLabels[adminWorkspace(user.roleSlugs)]}</p>
          <AdminBreadcrumbs permissions={user.permissions} />
          {children}
        </main>
      </div>
    </div>
  );
}
