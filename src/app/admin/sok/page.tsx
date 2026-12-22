import { QueryForm } from "@/components/QueryForm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission, hasOperationalPermission } from "@/lib/permissions";
import { searchableKinds, adminSearchKinds, parseAdminSearchKind } from "@/lib/admin-search";
import { searchAdminRecords } from "@/lib/repositories/admin-search";
import { AdminPagination, parseAdminPage, parseAdminPageSize } from "@/components/admin/AdminPagination";

export const metadata = { title: "Sök i administrationen" };

export default async function AdminSearchPage({ searchParams }: {
  searchParams: Promise<{ q?: string; typ?: string; sida?: string; sidstorlek?: string }>;
}) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId) redirect("/logga-in");
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 120) : "";
  const kind = parseAdminSearchKind(params.typ);
  const kinds = searchableKinds(user);
  if (!kinds.length || (kind && !kinds.includes(kind))) return <div className="space-y-4">
    <h1 className="text-2xl font-bold">Sök i administrationen</h1>
    <p>Du har inga sökbara register i detta urval.</p>
    {kinds.length > 0 && <Link className="btn-secondary" href="/admin/sok">Alla sökbara register</Link>}
    {hasPermission(user.permissions, "reports", "read") && <Link className="btn-secondary" href="/admin/rapporter">Filtrera rapporter</Link>}
    {hasOperationalPermission(user, "applications", "read") && <Link className="btn-secondary" href="/admin/ansokningar">Filtrera ansökningar</Link>}
    <Link className="btn-secondary" href="/admin">Till översikten</Link>
  </div>;
  const pageSize = parseAdminPageSize(params.sidstorlek);
  const page = parseAdminPage(params.sida, pageSize);
  const sections = await searchAdminRecords(q, kind, page, pageSize);
  return <div className="mx-auto max-w-5xl space-y-6">
    <header><h1 className="text-2xl font-bold">Sök i administrationen</h1><p className="mt-1 text-stone-600">Sök bland fastigheter, bostäder, lokaler, övriga objekt, personer och ärenden som du har behörighet att se.</p></header>
    <QueryForm role="search" className="card flex flex-wrap items-end gap-3 p-4"><input type="hidden" name="sidstorlek" value={pageSize}/>
      <div className="min-w-0 flex-1"><label htmlFor="search-query" className="label">Namn, adress eller nummer</label><input id="search-query" name="q" type="search" minLength={2} maxLength={120} required defaultValue={q} className="input" /></div>
      {kind && <input type="hidden" name="typ" value={kind} />}
      <button type="submit" className="btn-primary">Sök</button>
      {q && <Link href="/admin/sok" className="btn-secondary">Rensa</Link>}
    </QueryForm>
    {kind && <Link href={`/admin/sok?${new URLSearchParams({ q })}`} className="inline-flex min-h-11 items-center font-medium text-brand-700 underline">Alla sökresultat</Link>}
    {q.length < 2 ? <p className="card p-5 text-stone-600">Ange minst två tecken för att söka.</p> : <>
      <p role="status" className="text-sm text-stone-600">{sections.reduce((total, section) => total + section.total, 0)} träffar{kind ? ` i ${adminSearchKinds[kind].toLocaleLowerCase("sv")}` : ""} för ”{q}”.</p>
      {sections.map(section => <section key={section.kind} aria-labelledby={`search-${section.kind}`} className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b p-4"><h2 id={`search-${section.kind}`} className="font-semibold">{section.label} ({section.total})</h2>{!kind && section.total > section.items.length && <Link className="btn-secondary" href={`/admin/sok?${new URLSearchParams({ q, typ: section.kind })}`}>Visa alla</Link>}</div>
        {section.unavailable ? <p role="alert" className="p-4 text-red-800">Sökningen kunde inte slutföras. Försök igen.</p> : section.items.length ? <ul className="divide-y">{section.items.map(item => <li key={item.id}><Link href={item.href} className="block min-h-11 p-4 hover:bg-stone-50"><p className="break-words font-medium text-brand-800">{item.title}</p><p className="break-words text-sm text-stone-600">{item.description}</p></Link></li>)}</ul> : <p className="p-4 text-sm text-stone-600">Inga träffar i detta urval.</p>}
      </section>)}
      {kind && sections[0] && <AdminPagination pageSize={pageSize} page={page} total={sections[0].total} query={{ q, typ: kind }} />}
    </>}
  </div>;
}
