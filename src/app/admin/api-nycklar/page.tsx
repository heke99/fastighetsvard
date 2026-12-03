import { QueryForm } from "@/components/QueryForm";
import { apiKeyStatus } from "@/lib/api/key-status";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { AdminPagination, parseAdminPage, parseAdminPageSize } from "@/components/admin/AdminPagination";
import { listApiKeyWorkspace } from "@/lib/repositories/api-key-workspace";
import { workspaceRecordId } from "@/lib/work-order-workspace";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { apiScopeLabel } from "@/lib/settings-navigation";
import { ApiKeyCreateForm } from "./ApiKeyCreateForm";
import { ApiKeyRevokeForm } from "./ApiKeyRevokeForm";

export const metadata = { title: "Admin – API-nycklar" };

export default async function AdminApiKeysPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId || !hasPermission(user.permissions, "apikeys", "read")) redirect("/admin");
  const params = await searchParams;
  const pageSize = parseAdminPageSize(params.sidstorlek);
  const page = parseAdminPage(params.sida, pageSize);
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 120) : "";
  const status = params.status === "active" || params.status === "expired" || params.status === "revoked" ? params.status : "all";
  const detailId = params.nyckel ? workspaceRecordId(params.nyckel) ? params.nyckel : notFound() : undefined;
  const canCreate = hasPermission(user.permissions, "apikeys", "create");
  const canRevoke = hasPermission(user.permissions, "apikeys", "delete");
  const creating = params.vy === "ny" && canCreate;
  const { items, total } = creating ? { items: [], total: 0 } : await listApiKeyWorkspace({ pageSize, page: detailId ? 1 : page, search: detailId ? "" : search, status: detailId ? "all" : status, id: detailId });
  if (detailId && !items.length) notFound();
  const query = { sidstorlek: String(pageSize), status, ...(search ? { q: search } : {}) };
  return <div className="space-y-6">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">{creating ? "Ny API-nyckel" : detailId ? "API-nyckel" : "API-nycklar"}</h1><p className="mt-1 text-sm text-stone-600">Hantera vilka externa system som får tillgång till FaddeBo via API. <a href="/api/v1/openapi" className="inline-flex min-h-11 items-center text-brand-700 underline">Öppna API-dokumentationen</a>.</p></div>{creating || detailId ? <Link href={`/admin/api-nycklar?${new URLSearchParams({ ...query, sida: String(page) })}`} className="btn-secondary">Till API-nycklar</Link> : canCreate && <Link href="/admin/api-nycklar?vy=ny" className="btn-primary">Ny API-nyckel</Link>}</header>
    {creating ? <section className="card max-w-4xl space-y-4 p-5" aria-labelledby="create-key-heading"><h2 id="create-key-heading" className="font-semibold">Välj integrationens åtkomst</h2><p className="text-sm text-stone-600">Den fullständiga nyckeln visas en gång när den skapas.</p><ApiKeyCreateForm /></section> : <>
      {!detailId && <QueryForm className="card flex flex-wrap items-end gap-3 p-4"><input type="hidden" name="sidstorlek" value={pageSize} /><div className="min-w-0 w-full sm:w-auto sm:min-w-48 sm:flex-1"><label htmlFor="key-search" className="label">Sök nyckelnamn</label><input id="key-search" name="q" type="search" defaultValue={search} maxLength={120} className="input" /></div><div><label htmlFor="key-state" className="label">Status</label><select id="key-state" name="status" defaultValue={status} className="input"><option value="all">Alla nycklar</option><option value="active">Aktiva</option><option value="expired">Utgångna</option><option value="revoked">Spärrade</option></select></div><button type="submit" className="btn-primary">Sök</button><Link href="/admin/api-nycklar" className="btn-secondary">Rensa</Link></QueryForm>}
      {!detailId && <p className="text-sm text-stone-600">{total} API-nycklar i urvalet.</p>}
      {!items.length && <div className="card space-y-3 p-8 text-center"><p>{page > 1 ? "Inga API-nycklar finns på den här sidan." : search || status !== "all" ? "Inga API-nycklar matchar urvalet." : "Inga API-nycklar har skapats."}</p>{page > 1 ? <Link href={`/admin/api-nycklar?${new URLSearchParams(query)}`} className="btn-secondary">Till första sidan</Link> : search || status !== "all" ? <Link href="/admin/api-nycklar" className="btn-secondary">Visa alla nycklar</Link> : canCreate && <Link href="/admin/api-nycklar?vy=ny" className="btn-primary">Skapa första nyckeln</Link>}</div>}
      <ul className="space-y-4">{items.map(key => { const state = apiKeyStatus(key); const active = state === "active"; return <li key={key.id} className="card space-y-4 p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold">{detailId ? key.name : <Link href={`/admin/api-nycklar?${new URLSearchParams({ ...query, sida: String(page), nyckel: key.id })}`} className="inline-flex min-h-11 items-center text-brand-800 underline">{key.name}</Link>}</h2><p className="font-mono text-sm text-stone-600">{key.keyPrefix}…</p></div><span className={`badge ${active ? "bg-brand-100 text-brand-800" : "bg-stone-100 text-stone-700"}`}>{({ active: "Aktiv", expired: "Utgången", disabled: "Avstängd", revoked: "Spärrad" })[state]}</span></div><dl className="grid gap-3 text-sm sm:grid-cols-2"><div><dt className="font-semibold">Senast använd</dt><dd>{key.lastUsedAt ? formatViewingDateTime(key.lastUsedAt) : "Inte använd"}</dd></div><div><dt className="font-semibold">Giltighet</dt><dd>{key.expiresAt ? formatViewingDateTime(key.expiresAt) : "Ingen sista giltighetsdag"}</dd></div>{detailId && <><div><dt className="font-semibold">Skapad</dt><dd>{formatViewingDateTime(key.createdAt)}</dd></div><div><dt className="font-semibold">Tillåtna IP-adresser</dt><dd className="break-all">{key.allowedIps?.length ? key.allowedIps.join(", ") : "Alla IP-adresser"}</dd></div><div className="sm:col-span-2"><dt className="font-semibold">Behörigheter</dt><dd><ul className="mt-2 flex flex-wrap gap-2">{key.scopes.map((scope: string) => <li key={scope} className="badge bg-stone-100 text-stone-700">{apiScopeLabel(scope)}</li>)}</ul></dd></div></>}</dl>{detailId && canRevoke && key.isActive && !key.revokedAt && <ApiKeyRevokeForm id={key.id} name={key.name} />}</li>; })}</ul>
      {!detailId && <AdminPagination page={page} total={total} query={query} pageSize={pageSize} />}
    </>}
  </div>;
}
