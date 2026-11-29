import "server-only";
import { requirePermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { auditDateBoundary, type AuditFilters } from "@/lib/admin-audit";
import { readWorkspaceUserLabels } from "@/lib/repositories/workspace-user-labels";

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
  return { events: events.map(event => ({ ...event, actorName: event.userId ? labels.get(event.userId)?.name ?? "Tidigare användare" : event.actorType === "system" ? "System" : event.actorType === "api_key" ? "API-nyckel" : "Annan aktör" })), total };
}
