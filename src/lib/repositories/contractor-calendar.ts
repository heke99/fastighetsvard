import "server-only";
import { getCurrentUser } from "@/lib/auth";
import { isContractorAccount } from "@/lib/role-routing";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { WorkOrderStatus } from "@/lib/database-types";

export interface ContractorCalendarOrder { id: string; orderNumber: number; title: string; status: WorkOrderStatus; scheduledAt: string; day: string }
export async function getContractorCalendar(month: string, day: string | null = null, page = 1, limit = 50) {
  const user = await getCurrentUser();
  if (!user?.organizationId || !user.supplierId || !isContractorAccount(user.roleSlugs)) throw new Error("Behörighet saknas.");
  const client = await createServerSupabaseClient();
  const safeLimit = Number.isInteger(limit) ? Math.min(50, Math.max(1, limit)) : 50;
  const safePage = Number.isSafeInteger(page) && page > 0 && page <= 100_000 ? page : 1;
  const { data, error } = await client.rpc("current_contractor_work_order_calendar", { p_month: `${month}-01`, p_day: day, p_offset: (safePage - 1) * safeLimit, p_limit: safeLimit });
  if (error) throw new Error(`Kalendern kunde inte hämtas (${error.code}).`);
  const result = data as { items?: ContractorCalendarOrder[]; total?: number; days?: Record<string, number> } | null;
  return { items: result?.items ?? [], total: result?.total ?? 0, days: result?.days ?? {} };
}
