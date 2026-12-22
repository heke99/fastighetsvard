import "server-only";
import { cache } from "react";
import { getCurrentUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type InboxKind = "message" | "notification";
export const INBOX_PAGE_SIZE = 50;

export interface InboxItem {
  id: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
  staffMessageBatchId?: string | null;
  senderPersonId?: string | null;
  senderName?: string | null;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  isImportant?: boolean;
}

export const inboxContextLabels: Record<string, string> = { maintenance_request: "Felanmälan", contract: "Avtal", application: "Ansökan", property: "Boende", viewing: "Visning" };
export interface InboxFilters { search?: string; entityType?: string; entityId?: string; importantOnly?: boolean }
export function inboxFilters(params: { q?: string; arendetyp?: string; arende?: string; viktigt?: string }): InboxFilters {
  return { search: typeof params.q === "string" ? params.q.trim().slice(0, 120) : "",
    entityType: typeof params.arendetyp === "string" && Object.hasOwn(inboxContextLabels, params.arendetyp) && typeof params.arende === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(params.arende) ? params.arendetyp : undefined,
    entityId: typeof params.arendetyp === "string" && Object.hasOwn(inboxContextLabels, params.arendetyp) && typeof params.arende === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(params.arende) ? params.arende : undefined,
    importantOnly: params.viktigt === "1" };
}

function configuration(kind: InboxKind) {
  return kind === "notification"
    ? { table: "Notification", owner: "personId", columns: "id,title,body,readAt,createdAt,relatedEntityType,relatedEntityId,isImportant" }
    : { table: "Message", owner: "recipientPersonId", columns: "id,title:subject,body,readAt,createdAt,staffMessageBatchId,senderPersonId,relatedEntityType,relatedEntityId,isImportant" };
}

/** Signed-in RLS context plus explicit organization and recipient predicates. */
export async function listMyInboxPage(kind: InboxKind, page: number, unreadOnly: boolean, filters: InboxFilters = {}, pageSize = INBOX_PAGE_SIZE) {
  const user = await getCurrentUser();
  if (!user?.personId || !user.organizationId) return { items: [] as InboxItem[], total: 0 };
  const client = await createServerSupabaseClient();
  const safePage = Number.isSafeInteger(page) && page > 0 && page <= 100_000 ? page : 1;
  const limit = Number.isInteger(pageSize) ? Math.min(50, Math.max(1, pageSize)) : INBOX_PAGE_SIZE;
  const { data, error } = await client.rpc("current_person_inbox_page", {
    p_kind: kind, p_offset: (safePage - 1) * limit, p_limit: limit, p_unread: unreadOnly,
    p_search: filters.search?.trim().slice(0, 120) || null, p_entity_type: filters.entityType ?? null,
    p_entity_id: filters.entityId ?? null, p_important_only: filters.importantOnly === true,
  });
  if (error) throw new Error(`Inkorgen kunde inte hämtas (${error.code}).`);
  const result = data as { items?: InboxItem[]; total?: number } | null;
  return { items: result?.items ?? [], total: result?.total ?? 0 };
}

type InboxLink = { label: string; href: string };
type InboxContext = InboxLink | { choices: InboxLink[] };
export async function getMyInboxContext(item: InboxItem): Promise<InboxContext | null> {
  if (!item.relatedEntityType || !item.relatedEntityId) return null;
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("current_person_inbox_context", item.staffMessageBatchId
    ? { p_entity_type: "staff_message", p_entity_id: item.id }
    : { p_entity_type: item.relatedEntityType, p_entity_id: item.relatedEntityId });
  if (error) throw new Error(`Ärendelänken kunde inte hämtas (${error.code}).`);
  return data as InboxContext | null;
}

export const getMyInboxUnreadCounts = cache(async () => {
  const user = await getCurrentUser();
  if (!user?.personId || !user.organizationId) return { messages: 0, notifications: 0 };
  const client = await createServerSupabaseClient();
  const results = await Promise.all([client.from("Message").select("id", { count: "exact", head: true }).eq("organizationId", user.organizationId).eq("recipientPersonId", user.personId).is("readAt", null),
    client.from("Notification").select("id", { count: "exact", head: true }).eq("organizationId", user.organizationId).eq("personId", user.personId).is("readAt", null)]);
  if (results.some(result => result.error)) throw new Error("Antalet olästa meddelanden kunde inte hämtas.");
  return { messages: results[0].count ?? 0, notifications: results[1].count ?? 0 };
});

export async function getMyInboxUnreadCount() {
  const { messages, notifications } = await getMyInboxUnreadCounts();
  return messages + notifications;
}

export async function getMyInboxItem(kind: InboxKind, id: string): Promise<InboxItem | null> {
  const user = await getCurrentUser();
  if (!user?.personId || !user.organizationId || !id || id.length > 100) return null;
  const client = await createServerSupabaseClient();
  const config = configuration(kind);
  const { data, error } = await client.from(config.table).select(config.columns)
    .eq("organizationId", user.organizationId).eq(config.owner, user.personId).eq("id", id).maybeSingle();
  if (error) throw new Error(`Meddelandet kunde inte hämtas (${error.code}).`);
  if (!data) return null;
  const item = data as unknown as InboxItem;
  if (kind !== "message" || !item.senderPersonId) return item;
  const sender = await createAdminClient().from("Person").select("firstName,lastName,protectedIdentity")
    .eq("organizationId", user.organizationId).eq("id", item.senderPersonId).maybeSingle();
  if (sender.error) throw new Error(`Avsändaren kunde inte hämtas (${sender.error.code}).`);
  return {
    ...item,
    senderName: sender.data?.protectedIdentity ? "Skyddad person"
      : sender.data ? `${sender.data.firstName} ${sender.data.lastName}` : null,
  };
}
