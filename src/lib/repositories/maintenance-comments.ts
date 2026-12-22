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
  requestFollowUp?: boolean;
}) {
  const { error } = await createAdminClient().rpc("add_shared_maintenance_reply_once", {
    p_organization_id: input.organizationId,
    p_request_id: input.requestId,
    p_actor_user_id: input.actorUserId,
    p_person_id: input.personId ?? null,
    p_author_name: input.authorName,
    p_body: input.body,
    p_operation_id: input.operationId,
    ...(input.requestFollowUp ? { p_request_follow_up: true } : {}),
  });
  if (error?.message.includes("maintenance_follow_up_unstaffed")) throw new Error("Det saknas en ansvarig förvaltare. Din begäran har inte skickats. Kontakta oss direkt.");
  if (error?.message.includes("maintenance_request_open")) throw new Error("Ärendet är redan öppet. Ladda om för att se aktuell status.");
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
