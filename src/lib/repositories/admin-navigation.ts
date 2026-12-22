import "server-only";
import { NEW_WORK_ORDER_STATUSES } from "@/lib/work-order-workspace";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission, propertyScopeForPermission } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";

/** Exact counts of new, actionable items, scoped before reading any data. */
export async function getAdminNavigationCounts(): Promise<Record<string, number>> {
  const user = await getCurrentUser();
  if (!user?.organizationId) return {};
  const admin = createAdminClient();
  const organizationId = user.organizationId;
  const applicationScope = propertyScopeForPermission(user, "applications", "read");
  let applications = admin.from("Application").select("id,scopeListing:Listing!Application_listingId_fkey!inner(scopeUnit:Unit!Listing_unitId_fkey!inner(propertyId))", { count: "exact", head: true })
    .eq("organizationId", organizationId).in("status", ["SUBMITTED", "RECEIVED"]);
  if (applicationScope?.length) applications = applications.in("scopeListing.scopeUnit.propertyId", applicationScope);
  const queries = [
    ["/admin/ansokningar", applicationScope?.length === 0 ? null : applications],
    ["/admin/felanmalan", hasPermission(user.permissions, "maintenance", "read") ? admin.from("MaintenanceRequest").select("id", { count: "exact", head: true }).eq("organizationId", organizationId).eq("status", "RECEIVED") : null],
    ["/admin/arbetsorder", hasPermission(user.permissions, "workorders", "read") ? admin.from("WorkOrder").select("id", { count: "exact", head: true }).eq("organizationId", organizationId).in("status", NEW_WORK_ORDER_STATUSES) : null],
  ] as const;
  const results = await Promise.all(queries.map(async ([href, query]) => {
    if (!query) return [href, 0] as const;
    const { count, error } = await query;
    if (error) {
      console.error("Navigation count unavailable", { href, code: error.code });
      return [href, null] as const;
    }
    return [href, count ?? 0] as const;
  }));
  const counts: Record<string, number> = {};
  for (const [href, value] of results) if (value !== null) counts[href] = value;
  return counts;
}
