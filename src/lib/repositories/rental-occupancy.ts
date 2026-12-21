import "server-only";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import type { RentalOccupancySummary } from "@/lib/rental-occupancy";

export async function getRentalOccupancy(propertyId?: string, now = new Date()) {
  const user = await getCurrentUser();
  if (!user?.organizationId || !hasPermission(user.permissions, "reports", "read")) return null;
  const client = createAdminClient();
  const args = {
    p_organization_id: user.organizationId,
    p_actor_user_id: user.id,
    p_property_id: propertyId || null,
    p_unit_type: null,
    p_now: now.toISOString(),
  };
  // Only retry this read. Keep the same scope and reference instant across midnight.
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { data, error, status } = await client.rpc("rental_occupancy_summary", args);
    if (!error && data) return data as RentalOccupancySummary;
    const code = error?.code ?? "";
    const retry = attempt === 1 && ![401, 403].includes(status) && code !== "42501" &&
      (status === 0 || [502, 503, 504].includes(status) || (!error && data == null));
    console.warn("Rental occupancy summary unavailable", {
      code: /^[A-Z0-9]{5,8}$/.test(code) ? code : "invalid_response", status, attempt, retry,
    });
    if (!retry) break;
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error("Avtalsbeläggningen kunde inte hämtas. Försök igen.");
}
