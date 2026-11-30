import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

type ListingTarget =
  | { unitId: string; listingId?: string }
  | { listingId: string }
  | { mediaId: string };

export async function listingTargetInScope(
  organizationId: string,
  propertyIds: string[] | null,
  target: ListingTarget,
): Promise<boolean> {
  if (!organizationId.trim() || propertyIds?.length === 0) return false;
  const validId = (id: unknown): id is string => typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
  if (("unitId" in target && !validId(target.unitId)) ||
      ("listingId" in target && target.listingId !== undefined && !validId(target.listingId)) ||
      ("mediaId" in target && !validId(target.mediaId))) return false;
  const admin = createAdminClient();
  let unitId = "unitId" in target ? target.unitId : undefined;

  if ("listingId" in target && target.listingId) {
    const { data, error } = await admin.from("Listing").select("unitId")
      .eq("id", target.listingId).eq("organizationId", organizationId).maybeSingle();
    if (error) throw new Error("Annonsens behörighet kunde inte verifieras.");
    if (!data || (unitId && data.unitId !== unitId)) return false;
    unitId = data.unitId;
  }

  if ("mediaId" in target) {
    const { data, error } = await admin.from("UnitMedia").select("unitId")
      .eq("id", target.mediaId).maybeSingle();
    if (error) throw new Error("Bildens behörighet kunde inte verifieras.");
    if (!data) return false;
    unitId = data.unitId;
  }

  if (!unitId) return false;
  let query = admin.from("Unit").select("id").eq("id", unitId).eq("organizationId", organizationId);
  if (propertyIds !== null) query = query.in("propertyId", propertyIds);
  const { data, error } = await query.maybeSingle();
  if (error) throw new Error("Objektets behörighet kunde inte verifieras.");
  return Boolean(data);
}
