import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

export interface MaintenanceReceipt {
  id: string;
  requestNumber: number;
  title: string;
  category: string;
  subcategory: string | null;
  propertyId: string;
  unitId: string | null;
  isEmergency: boolean;
}

/** Resolve only the signed-in person's own operation and current case in this organization. */
export async function readPortalMaintenanceReceipt(
  organizationId: string, personId: string, operationId: string, expectedId?: string,
): Promise<MaintenanceReceipt | undefined> {
  try {
    const db = createAdminClient();
    const operation = await db.from("PortalMaintenanceOperation").select("receipt")
      .eq("organizationId", organizationId).eq("personId", personId).eq("operationId", operationId).maybeSingle();
    const id = operation.data?.receipt?.id;
    if (operation.error || typeof id !== "string" || !id || (expectedId && expectedId !== id)) return;
    const request = await db.from("MaintenanceRequest")
      .select("id,requestNumber,title,category,subcategory,propertyId,unitId,isEmergency")
      .eq("organizationId", organizationId).eq("personId", personId).eq("id", id).maybeSingle();
    if (request.error || !request.data) return;
    return request.data;
  } catch {
    // A read failure must never turn a completed command into another submission.
    return undefined;
  }
}
