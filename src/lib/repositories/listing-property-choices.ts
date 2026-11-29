import "server-only";
import { getCurrentUser } from "@/lib/auth";
import { propertyScopeForPermission } from "@/lib/permissions";
import { adminSearchPattern } from "@/lib/admin-search";
import { createAdminClient } from "@/lib/supabase/admin";

export async function listingPropertyChoices(search = "", page = 1, selectedId?: string) {
  const actor = await getCurrentUser();
  if (!actor?.organizationId) return null;
  const scope = propertyScopeForPermission(actor, "listings", "read");
  if (scope?.length === 0) return null;
  const safePage = Number.isSafeInteger(page) && page > 0 && page * 20 <= 2_147_483_647 ? page : 1;
  let query = createAdminClient().from("Property").select("id,name,address,city", { count: "exact" }).eq("organizationId", actor.organizationId);
  if (scope !== null) query = query.in("id", scope);
  if (selectedId) query = query.eq("id", selectedId);
  else if (search.trim()) { const pattern = adminSearchPattern(search); query = query.or(`name.ilike.${pattern},address.ilike.${pattern},city.ilike.${pattern}`); }
  const { data, error, count } = await query.order("name").order("id").range((safePage - 1) * 20, safePage * 20 - 1);
  if (error && error.code !== "PGRST103") throw new Error("Fastigheterna kunde inte hämtas. Försök igen.");
  return { items: (data ?? []).map(property => ({ id: String(property.id), name: [property.name, property.address, property.city].filter(Boolean).join(" · ") })), total: count ?? 0 };
}
