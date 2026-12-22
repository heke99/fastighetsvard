import "server-only";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminSearchPattern } from "@/lib/admin-search";
import { reportStatusLabel } from "@/lib/report-workspace";
import { maintenanceUnitLabel } from "@/lib/maintenance-location-label";
export type ContractUnitChoice = { id: string; label: string; rent: string; deposit: string; noticePeriodMonths: number };
export async function contractUnitChoices(search = "", page = 1): Promise<{ items: ContractUnitChoice[]; total: number }> {
  const actor = await getCurrentUser();
  if (!actor?.organizationId || !hasPermission(actor.permissions, "contracts", "create")) throw new Error("Du saknar behörighet att registrera avtal.");
  let query = createAdminClient().from("contract_registration_unit_choices").select("id,propertyId,unitNumber,address,city,rent,deposit,noticePeriodMonths,status", { count: "exact" }).eq("organizationId",actor.organizationId);
  if (search) { const pattern = adminSearchPattern(search.trim().slice(0,120)); query = query.or(`unitNumber.ilike.${pattern},address.ilike.${pattern},city.ilike.${pattern}`); }
  const { data, error, count } = await query.order("unitNumber").order("id").range((page - 1) * 50, page * 50 - 1);
  if (error && error.code !== "PGRST103") throw new Error("Objekten kunde inte hämtas. Försök igen.");
  return { items: (data ?? []).map(row => ({ id: row.id, label: maintenanceUnitLabel({unitNumber:String(row.unitNumber),address:String(row.address ?? ""),city:String(row.city ?? "")}) + " · " + reportStatusLabel("units", String(row.status)) + " · Fastighets-ID " + row.propertyId, rent: row.rent == null ? "" : String(row.rent), deposit: row.deposit == null ? "" : String(row.deposit), noticePeriodMonths: row.noticePeriodMonths ?? 3 })), total: count ?? 0 };
}
