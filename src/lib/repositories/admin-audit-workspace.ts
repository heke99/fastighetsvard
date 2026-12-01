import "server-only";
import { requirePermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { auditDateBoundary, type AuditFilters } from "@/lib/admin-audit";
import { readWorkspaceUserLabels } from "@/lib/repositories/workspace-user-labels";
import { normalizedAuditKey, redactAuditSecrets } from "@/lib/audit-redaction";

// Audit snapshots are untrusted historical JSON, including nested relations.
function snapshotPersonReferences(...snapshots: unknown[]) {
  const ids = new Set<string>();
  let unsafe = false, historical = false, nodes = 0;
  function visit(value: unknown, depth: number) {
    if (unsafe) return;
    if (++nodes > 2048 || depth > 16) { unsafe = true; return; }
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) { for (const item of value) visit(item, depth + 1); return; }
    for (const [key, item] of Object.entries(value)) {
      const normalized = normalizedAuditKey(key);
      // Older JSON may use snake_case, plural nested objects or scalar
      // identity references. An embedded identity without a usable id is unsafe.
      const singular = /^(person|tenant|cotenant|applicant|mainapplicant|coapplicant|customer)$/;
      const plural = /^(persons|people|tenants|cotenants|applicants|coapplicants|customers)$/;
      const embeddedId = (entry: unknown) =>
        entry && typeof entry === "object" && !Array.isArray(entry)
          ? (entry as Record<string, unknown>).id : null;
      const references = /personid$/.test(normalized) && item != null ? [item]
        : /personids$/.test(normalized) && item != null ? (Array.isArray(item) ? item : [null])
        : singular.test(normalized) && item != null ? [embeddedId(item)]
        : plural.test(normalized) && item != null ? (Array.isArray(item) ? item.map(embeddedId) : [null])
        : [];
      for (const id of references) {
        if (typeof id !== "string" || !id.trim() || id.length > 200) { unsafe = true; return; }
        ids.add(id);
        if (ids.size > 50) { unsafe = true; return; }
      }
      if (normalized === "protectedidentity" && item !== false) historical = true;
      visit(item, depth + 1);
    }
  }
  for (const snapshot of snapshots) visit(snapshot, 0);
  return { ids, unsafe, historical };
}

export async function listAdminAuditWorkspace(organizationId: string, filters: AuditFilters, page = 1, pageSize = 50) {
  const actor = await requirePermission("audit", "read");
  if (actor.organizationId !== organizationId) throw new Error("Behörighet saknas för organisationen.");
  const size = [10, 25, 50, 100].includes(pageSize) ? pageSize : 50;
  const number = Number.isSafeInteger(page) && page > 0 && page * size <= 2_147_483_647 ? page : 1;
  let query = createAdminClient().from("AuditEvent")
    .select("id,userId,actorType,actorId,action,entityType,entityId,before,after,createdAt", { count: "exact" })
    .eq("organizationId", organizationId);
  if (filters.entity) query = query.eq("entityType", filters.entity);
  if (filters.action) query = query.eq("action", filters.action);
  if (filters.actor) query = query.eq("actorType", filters.actor);
  if (filters.record) query = query.eq("entityId", filters.record);
  const from = auditDateBoundary(filters.from), until = auditDateBoundary(filters.to, true);
  if (from) query = query.gte("createdAt", from);
  if (until) query = query.lt("createdAt", until);
  const result = await query.order("createdAt", { ascending: false }).order("id").range((number - 1) * size, number * size - 1);
  if (result.error && result.error.code !== "PGRST103") throw new Error("Revisionsloggen kunde inte läsas. Försök igen.");
  let total = result.count ?? 0;
  if (result.error?.code === "PGRST103") {
    const recount = await query.range(0, 0);
    if (recount.error && recount.error.code !== "PGRST103") throw new Error("Antalet revisionshändelser kunde inte läsas.");
    total = recount.count ?? 0;
  }
  const events = result.data ?? [];
  const labels = await readWorkspaceUserLabels(organizationId, events.map(event => event.userId).filter((id): id is string => Boolean(id)));
  const directPersonIds = events.flatMap(event => [
    event.entityType === "person" ? event.entityId : null,
    event.actorType === "person" ? event.actorId : null,
  ]).filter((id): id is string => typeof id === "string" && Boolean(id.trim()));
  const targetUserIds = [...new Set(events.filter(event => event.entityType === "user").map(event => event.entityId).filter((id): id is string => Boolean(id)))];
  const admin = createAdminClient();
  const targetUsers = targetUserIds.length
    ? await admin.from("User").select("id,personId").eq("organizationId", organizationId).in("id", targetUserIds)
    : { data: [], error: null };
  if (targetUsers.error) throw new Error("Revisionsloggens personkopplingar kunde inte kontrolleras.");
  const users = new Map<string, string | null>((targetUsers.data ?? []).map(row => [String(row.id), typeof row.personId === "string" ? row.personId : null] as const));
  const references = events.map(event => snapshotPersonReferences(event.before, event.after));
  const personIds = [...new Set([...directPersonIds, ...[...users.values()].filter((id): id is string => Boolean(id)),
    ...references.flatMap(ref => ref.unsafe || ref.historical ? [] : [...ref.ids])])];
  // Bounded queries keep the protection check scoped even for multi-party snapshots.
  const protection = new Map<string, boolean>();
  for (let offset = 0; offset < personIds.length; offset += 50) {
    const persons = await admin.from("Person").select("id,protectedIdentity").eq("organizationId", organizationId).in("id", personIds.slice(offset, offset + 50));
    if (persons.error) throw new Error("Revisionsloggens skyddade uppgifter kunde inte kontrolleras.");
    for (const row of persons.data ?? []) protection.set(String(row.id), row.protectedIdentity !== false);
  }
  return { events: events.map((event, index) => {
    const directIdentity = event.entityType === "person" || event.entityType === "user";
    const personId = event.entityType === "person" ? event.entityId : event.entityId ? users.get(event.entityId) : null;
    // Keep event metadata, never return private snapshots through the generic log.
    // Historical protection and unresolved references fail closed for every entity type.
    const ref = references[index];
    const protectedDetails = ref.unsafe || ref.historical || [...ref.ids].some(id => protection.get(id) !== false) ||
      (directIdentity && (!personId || protection.get(personId) !== false)) ||
      (event.actorType === "person" && (!event.actorId || protection.get(event.actorId) !== false));
    return { ...event, before: protectedDetails ? null : redactAuditSecrets(event.before), after: protectedDetails ? null : redactAuditSecrets(event.after), protectedDetails, actorName: event.userId ? labels.get(event.userId)?.name ?? "Tidigare användare" : event.actorType === "system" ? "System" : event.actorType === "api_key" ? "API-nyckel" : "Annan aktör" }; }), total };
}
