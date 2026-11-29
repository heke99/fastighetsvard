import "server-only";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ReportFilters, ReportSnapshot } from "@/lib/report-workspace";

export async function getReportWorkspace(filters: ReportFilters, exportAll = false) {
  const user = await getCurrentUser();
  if (!user?.organizationId || !hasPermission(user.permissions, "reports", "read") || (exportAll && !hasPermission(user.permissions, "reports", "export"))) throw new Error("Behörighet till rapporten saknas.");
  const { data, error } = await createAdminClient().rpc("report_workspace", {
    p_organization_id: user.organizationId, p_actor_user_id: user.id, p_from: filters.from, p_to: filters.to,
    p_property_id: filters.propertyId || null, p_unit_type: filters.unitType || null, p_metric: filters.metric || null,
    p_status: filters.status || null, p_currency: filters.currency || null, p_period: filters.period,
    p_offset: exportAll ? 0 : (filters.page - 1) * 50, p_limit: exportAll ? 0 : 50, p_now: new Date().toISOString(),
  });
  if (error || !data) throw new Error("Rapporten kunde inte hämtas. Kontrollera urvalet och försök igen.");
  return data as ReportSnapshot;
}

export async function searchReportProperties(query: string, page: number) {
  const user = await getCurrentUser();
  if (!user?.organizationId || !hasPermission(user.permissions, "reports", "read")) return null;
  const escaped = query.trim().slice(0, 120).replace(/[\\%_]/g, value => `\\${value}`);
  const base = () => { let q = createAdminClient().from("Property").select("id,name", { count: "exact" }).eq("organizationId", user.organizationId!); if (escaped) q = q.ilike("name", `%${escaped}%`); return q; };
  const { data, error, count } = await base().order("name").order("id").range((page - 1) * 20, page * 20 - 1);
  if (error && error.code !== "PGRST103") throw new Error("Fastigheterna kunde inte hämtas.");
  if (error) {
    let countQuery = createAdminClient().from("Property").select("id", { count: "exact", head: true }).eq("organizationId", user.organizationId);
    if (escaped) countQuery = countQuery.ilike("name", `%${escaped}%`);
    const fallback = await countQuery;
    if (fallback.error) throw new Error("Fastigheterna kunde inte räknas.");
    return { items: [], total: fallback.count ?? 0, page };
  }
  return { items: (data ?? []).map(row => ({ id: String(row.id), name: String(row.name) })), total: count ?? 0, page };
}
