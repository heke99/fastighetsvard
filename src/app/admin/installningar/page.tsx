import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getRoleDisplayNames } from "@/lib/permissions";
import { settingsNavigation } from "@/lib/settings-navigation";

export const metadata = { title: "Admin – Inställningar" };

export default async function SettingsPage() {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId) redirect("/admin");
  const links = settingsNavigation(user.permissions);
  return <div className="space-y-6">
    <header><h1 className="text-2xl font-bold">Inställningar</h1><p className="mt-1 text-stone-600">Hantera personal, åtkomst och kopplingar till andra system.</p></header>
    <section className="card p-5" aria-labelledby="access-heading"><h2 id="access-heading" className="font-semibold">Din åtkomst</h2><p className="mt-2 text-sm text-stone-600">{getRoleDisplayNames(user.roleSlugs, user.roleNames).join(" · ")}</p><p className="mt-2 text-sm text-stone-600">Vilka inställningar du kan hantera beror på dina behörigheter.</p></section>
    {links.length ? <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{links.map(link => <li key={link.href} className="min-w-0"><Link href={link.href} className="card block h-full space-y-2 break-words p-5 transition hover:border-brand-500"><h2 className="font-semibold text-brand-800">{link.title} <span aria-hidden="true">→</span></h2><p className="text-sm text-stone-600">{link.description}</p></Link></li>)}</ul> : <div className="card space-y-3 p-6"><p>Din roll har inga administrativa inställningar.</p><Link href="/admin" className="btn-secondary">Till översikten</Link></div>}
  </div>;
}
