import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { CurrentUser } from "@/lib/auth";

export function canReadDeliveryHistory(user: Pick<CurrentUser, "organizationId" | "supplierId" | "roleSlugs" | "permissions">) {
  return Boolean(user.organizationId && !user.supplierId && user.roleSlugs.includes("superadmin") && user.permissions.includes("*"));
}

type DeliveryReceipt = {
  id: string; created: string; completed: string | null; recipient: string | null; attempts: number;
  provider: string | null; status: string; reason: string | null; portalRead: string | null;
  events: Array<{ kind: string; time: string }>;
};

export async function deliveryHistory(user: CurrentUser, page: number, size: number) {
  if (!canReadDeliveryHistory(user)) return null;
  const {data,error} = await createAdminClient().rpc("portal_delivery_history",{
    p_org:user.organizationId, p_actor:user.id, p_offset:(page-1)*size, p_limit:size,
  });
  if (error || !Array.isArray(data?.items) || !Number.isSafeInteger(data.total)) return null;
  return data as {total:number;items:DeliveryReceipt[]};
}
