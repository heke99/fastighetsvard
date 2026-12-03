import { QueryForm } from "@/components/QueryForm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { AdminPagination, parseAdminPage, parseAdminPageSize } from "@/components/admin/AdminPagination";
import { AUDIT_ACTION_LABELS, AUDIT_ENTITY_LABELS, auditFieldLabel, readableAuditValue, auditFilterQuery, parseAuditFilters } from "@/lib/admin-audit";
import { listAdminAuditWorkspace } from "@/lib/repositories/admin-audit-workspace";
import { formatViewingDateTime } from "@/lib/viewing-time";

export const metadata = { title: "Admin – Revisionslogg" };

function ChangedValues({ before, after }: { before: unknown; after: unknown }) {
  const previous = before && typeof before === "object" && !Array.isArray(before) ? before as Record<string, unknown> : { uppgift: before };
  const current = after && typeof after === "object" && !Array.isArray(after) ? after as Record<string, unknown> : { uppgift: after };
  const keys = [...new Set([...Object.keys(previous), ...Object.keys(current)])].filter(key => JSON.stringify(previous[key]) !== JSON.stringify(current[key]));
  if (!keys.length) return <p className="text-sm text-stone-600">Inga sparade uppgifter ändrades.</p>;
  return <dl className="mt-3 space-y-3 text-sm">{keys.map(key => <div key={key} className="min-w-0 rounded-lg bg-stone-50 p-3"><dt className="break-words font-semibold">{auditFieldLabel(key)}</dt><dd className="mt-2 grid gap-2 sm:grid-cols-2"><div className="min-w-0"><span className="font-medium text-stone-600">Före</span><p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{readableAuditValue(previous[key])}</p></div><div className="min-w-0"><span className="font-medium text-stone-600">Efter</span><p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{readableAuditValue(current[key])}</p></div></dd></div>)}</dl>;
}

export default async function AdminAuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId || !hasPermission(user.permissions, "audit", "read")) redirect("/admin");
  const params = await searchParams;
  const { filters, error } = parseAuditFilters(params);
  const pageSize = parseAdminPageSize(params.sidstorlek);
  const page = parseAdminPage(params.sida, pageSize);
  const { events, total } = error ? { events: [], total: 0 } : await listAdminAuditWorkspace(user.organizationId, filters, page, pageSize);
  const query = { ...auditFilterQuery(filters), sidstorlek: String(pageSize) };

  return <div className="space-y-6">
    <header><h1 className="text-2xl font-bold text-stone-900">Revisionslogg</h1><p className="mt-1 text-sm text-stone-600">Se vem som gjorde ändringen, när den skedde och vilka uppgifter som ändrades.</p></header>
    <QueryForm className="card grid min-w-0 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
      <div className="min-w-0"><label htmlFor="audit-entity" className="label">Område</label><select id="audit-entity" name="entity" defaultValue={filters.entity} className="input"><option value="">Alla områden</option>{Object.entries(AUDIT_ENTITY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}{filters.entity && !Object.hasOwn(AUDIT_ENTITY_LABELS, filters.entity) && <option value={filters.entity}>Övrigt: {filters.entity}</option>}</select></div>
      <div className="min-w-0"><label htmlFor="audit-action" className="label">Åtgärd</label><select id="audit-action" name="action" defaultValue={filters.action} className="input"><option value="">Alla åtgärder</option>{Object.entries(AUDIT_ACTION_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}{filters.action && !Object.hasOwn(AUDIT_ACTION_LABELS, filters.action) && <option value={filters.action}>{filters.action}</option>}</select></div>
      <div className="min-w-0"><label htmlFor="audit-actor" className="label">Utförd av</label><select id="audit-actor" name="actor" defaultValue={filters.actor} className="input"><option value="">Alla aktörer</option><option value="user">Användare</option><option value="system">Systemet</option><option value="api_key">Integration med API-nyckel</option></select></div>
      <div className="min-w-0"><label htmlFor="audit-from" className="label">Från och med</label><input id="audit-from" name="fran" type="date" defaultValue={filters.from} className="input min-w-0" /></div>
      <div className="min-w-0"><label htmlFor="audit-to" className="label">Till och med</label><input id="audit-to" name="till" type="date" defaultValue={filters.to} className="input min-w-0" /></div>
      <div className="min-w-0"><label htmlFor="audit-record" className="label">Specifik posts ID (valfritt)</label><input id="audit-record" name="post" maxLength={128} defaultValue={filters.record} className="input" /></div>
      <input type="hidden" name="sidstorlek" value={pageSize} />
      <p className="text-sm text-stone-600 sm:col-span-2 lg:col-span-3">Datum avser hela kalenderdagar enligt svensk tid.</p>
      <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-3"><button type="submit" className="btn-primary">Visa händelser</button><Link href="/admin/revisionslogg" className="btn-secondary">Rensa filter</Link></div>
    </QueryForm>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {!error && <p className="text-sm text-stone-600">{total} händelser i urvalet.</p>}
    {!error && !events.length && <div className="card space-y-3 p-6"><p>{total > 0 ? "Inga händelser finns på den här sidan." : "Inga händelser matchar ditt urval."}</p><Link href={total > 0 ? `?${new URLSearchParams(query)}` : "/admin/revisionslogg"} className="btn-secondary">{total > 0 ? "Till första sidan" : "Visa alla händelser"}</Link></div>}
    <ol className="space-y-4">{events.map(event => <li key={event.id} className="card min-w-0 space-y-3 p-4 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-start justify-between gap-2"><h2 className="font-semibold text-stone-900">{AUDIT_ACTION_LABELS[event.action] ?? event.action} · {AUDIT_ENTITY_LABELS[event.entityType] ?? event.entityType}</h2><time dateTime={event.createdAt} className="text-sm text-stone-600">{formatViewingDateTime(event.createdAt)}</time></div>
      <dl className="grid gap-2 text-sm sm:grid-cols-2"><div><dt className="font-medium">Utförd av</dt><dd>{event.actorName}</dd></div><div><dt className="font-medium">Berörd funktion</dt><dd>{AUDIT_ENTITY_LABELS[event.entityType] ?? event.entityType}</dd></div>{event.entityId && <div className="sm:col-span-2"><dt className="font-medium">Post</dt><dd className="font-mono text-xs">{event.entityId}</dd></div>}</dl>
      {event.protectedDetails && <p className="text-sm text-stone-600">Ändrade uppgifter är skyddade eller kan inte verifieras. Händelsens metadata finns kvar.</p>}
      {Boolean(event.before || event.after) && <details><summary className="min-h-11 cursor-pointer py-3 text-sm font-medium text-brand-700">Visa ändrade uppgifter</summary><ChangedValues before={event.before} after={event.after} /></details>}
    </li>)}</ol>
    <AdminPagination page={page} total={total} query={query} pageSize={pageSize} />
  </div>;
}
