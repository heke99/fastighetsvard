import "server-only";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import type { RentalOccupancySummary } from "@/lib/rental-occupancy";

export async function getRentalOccupancy(propertyId?: string, now = new Date()) {
  const user = await getCurrentUser();
  if (!user?.organizationId || !hasPermission(user.permissions, "reports", "read")) return null;
  const { data, error } = await createAdminClient().rpc("rental_occupancy_summary", {
    p_organization_id: user.organizationId,
    p_actor_user_id: user.id,
    p_property_id: propertyId || null,
    p_unit_type: null,
    p_now: now.toISOString(),
  });
  if (error || !data) {
    // Record only the structured database code, not query arguments or row data.
    console.error("Rental occupancy summary failed", typeof error?.code === "string" && /^[A-Z0-9]{5,8}$/.test(error.code) ? error.code : "invalid_response");
    throw new Error("Avtalsbeläggningen kunde inte hämtas. Försök igen.");
  }
  return data as RentalOccupancySummary;
}
