import "server-only";
import { parsePageSize } from "@/lib/pagination";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { readAllRelationRows, RELATION_PAGE_SIZE } from "@/lib/repositories/relation-pagination";
import { workspaceRecordId } from "@/lib/work-order-workspace";
import type { NoteRecord } from "@/lib/repositories/notes";
import { readWorkspaceUserLabels } from "@/lib/repositories/workspace-user-labels";

/** Relations without an organization column are only read after the parent is authorized. */
export async function getMaintenanceWorkspaceHistory(requestId: string, messagePage = 1, historyPage = 1, requestedPageSize = 50, includeGuestMail = false) {
  const pageSize = parsePageSize(requestedPageSize);
  const user = await getCurrentUser();
  if (!user?.organizationId || !hasPermission(user.permissions, "maintenance", "read") || !workspaceRecordId(requestId)) return null;
  const admin = createAdminClient();
  const parent = await admin.from("MaintenanceRequest").select("id,personId").eq("organizationId", user.organizationId).eq("id", requestId).maybeSingle();
  if (parent.error) throw new Error("Ärendet kunde inte verifieras.");
  if (!parent.data) return null;
  const requestPersonId = parent.data.personId;
  const [messages, history] = await Promise.all([
    admin.from("MaintenanceComment").select("id,requestId,authorUserId,authorPersonId,body,createdAt", { count: "exact" }).eq("requestId", requestId).eq("isInternal", false)
      .order("createdAt", { ascending: false }).order("id").range((messagePage - 1) * pageSize, messagePage * pageSize - 1),
    admin.from("MaintenanceStatusEvent").select("id,fromStatus,toStatus,comment,createdAt", { count: "exact" }).eq("requestId", requestId)
      .order("createdAt", { ascending: false }).order("id").range((historyPage - 1) * pageSize, historyPage * pageSize - 1),
  ]);
  if ((messages.error && messages.error.code !== "PGRST103") || (history.error && history.error.code !== "PGRST103")) throw new Error("Ärendets historik kunde inte läsas.");
  const messageIds = (messages.data ?? []).map(message => message.id);
  const [authors, guestReplyStates] = await Promise.all([
    readWorkspaceUserLabels(user.organizationId, [...new Set((messages.data ?? []).map(row => row.authorUserId).filter(Boolean))]),
    includeGuestMail && messageIds.length ? admin.from("OutboxEvent").select("aggregateId,status")
      .eq("organizationId", user.organizationId).eq("aggregateType", "maintenance_comment")
      .eq("eventType", "maintenance.mail.guest_reply").in("aggregateId", messageIds) : { data: [], error: null },
  ]);
  if (guestReplyStates.error) throw new Error("Svarens utskicksstatus kunde inte läsas.");
  const states = new Map<string, string>((guestReplyStates.data ?? []).map(row => [row.aggregateId, row.status] as const));
  return {
    messages: (messages.data ?? []).map(({ authorPersonId, authorUserId, ...message }) => ({
      ...message, authorName: authorUserId ? authors.get(authorUserId)?.name ?? "Okänd avsändare" : "Okänd avsändare",
      emailStatus: states.get(message.id),
      isResidentReply: !!authorPersonId && authorPersonId === requestPersonId,
    })),
    messageTotal: messages.count ?? 0, history: history.data ?? [], historyTotal: history.count ?? 0,
  };
}

export async function listMaintenancePropertyChoices() {
  const user = await getCurrentUser();
  if (!user?.organizationId || !hasPermission(user.permissions, "maintenance", "read") || !hasPermission(user.permissions, "properties", "read")) return [];
  const { data, error } = await readAllRelationRows(afterId => {
    let query = createAdminClient().from("Property").select("id,name,address").eq("organizationId", user.organizationId!)
      .order("id").limit(RELATION_PAGE_SIZE);
    if (afterId) query = query.gt("id", afterId);
    return query;
  });
  if (error) throw new Error("Fastigheterna kunde inte läsas.");
  return (data ?? []).sort((a, b) => String(a.name).localeCompare(String(b.name), "sv"));
}

export async function listWorkspaceNotes(entityType: "MAINTENANCE_REQUEST" | "WORK_ORDER", entityId: string, page = 1, requestedPageSize = 50): Promise<{ notes: NoteRecord[]; total: number }> {
  const user = await getCurrentUser();
  const pageSize = parsePageSize(requestedPageSize);
  const resource = entityType === "WORK_ORDER" ? "workorders" : "maintenance";
  if (!user?.organizationId || !hasPermission(user.permissions, resource, "read") || !workspaceRecordId(entityId)) throw new Error("Behörighet saknas.");
  const admin = createAdminClient();
  const parent = await admin.from(entityType === "WORK_ORDER" ? "WorkOrder" : "MaintenanceRequest").select("id")
    .eq("organizationId", user.organizationId).eq("id", entityId).maybeSingle();
  if (parent.error) throw new Error("Objektet kunde inte verifieras.");
  if (!parent.data) return { notes: [], total: 0 };
  const { data, count, error } = await admin.from("Note").select("id,entityType,entityId,body,isInternal,createdAt,updatedAt,authorUserId", { count: "exact" })
    .eq("organizationId", user.organizationId).eq("entityType", entityType).eq("entityId", entityId).is("deletedAt", null)
    .order("createdAt", { ascending: false }).order("id").range((page - 1) * pageSize, page * pageSize - 1);
  if (error && error.code !== "PGRST103") throw new Error("Anteckningarna kunde inte läsas.");
  const rows = data ?? [];
  const ids = [...new Set(rows.map(row => row.authorUserId).filter(Boolean))];
  const authorMap = await readWorkspaceUserLabels(user.organizationId, ids);
  return { notes: rows.map(row => ({ ...row, author: authorMap.get(row.authorUserId) ?? null })) as NoteRecord[], total: count ?? 0 };
}
