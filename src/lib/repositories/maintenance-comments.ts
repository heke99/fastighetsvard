import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

export async function addSharedMaintenanceReply(input: {
  organizationId: string;
  requestId: string;
  actorUserId: string;
  personId?: string;
  authorName: string;
  body: string;
  operationId: string;
}) {
  const { error } = await createAdminClient().rpc("add_shared_maintenance_reply_once", {
    p_organization_id: input.organizationId,
    p_request_id: input.requestId,
    p_actor_user_id: input.actorUserId,
    p_person_id: input.personId ?? null,
    p_author_name: input.authorName,
    p_body: input.body,
    p_operation_id: input.operationId,
  });
  if (error) throw new Error(error.message.includes("maintenance_request_not_found")
    ? "Felanmälan hittades inte."
    : "Meddelandet kunde inte sparas.");
}

export async function listSharedMaintenanceReplies(requestIds: string[]) {
  if (requestIds.length === 0) return [];
  const { data, error } = await createAdminClient().from("MaintenanceComment")
    .select("id,requestId,authorName,body,createdAt")
    .in("requestId", requestIds)
    .eq("isInternal", false)
    .order("createdAt", { ascending: true })
    .order("id", { ascending: true });
  if (error) throw new Error("Meddelanden i felanmälan kunde inte hämtas.");
  return data ?? [];
}
