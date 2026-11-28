import "server-only";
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
  senderPersonId?: string | null;
  senderName?: string | null;
}

function configuration(kind: InboxKind) {
  return kind === "notification"
    ? { table: "Notification", owner: "personId", columns: "id,title,body,readAt,createdAt" }
    : { table: "Message", owner: "recipientPersonId", columns: "id,title:subject,body,readAt,createdAt,senderPersonId" };
}

/** Signed-in RLS context plus explicit organization and recipient predicates. */
export async function listMyInboxPage(kind: InboxKind, page: number, unreadOnly: boolean) {
  const user = await getCurrentUser();
  if (!user?.personId || !user.organizationId) return { items: [] as InboxItem[], total: 0 };
  const organizationId = user.organizationId;
  const personId = user.personId;
  const client = await createServerSupabaseClient();
  const config = configuration(kind);
  const safePage = Number.isSafeInteger(page) && page > 0 && page <= 100_000 ? page : 1;
  function query(head = false) {
    let result = client.from(config.table).select(config.columns, { count: "exact", head })
      .eq("organizationId", organizationId).eq(config.owner, personId);
    if (unreadOnly) result = result.is("readAt", null);
    return result;
  }
  const { data, error, count } = await query()
    .order("createdAt", { ascending: false }).order("id", { ascending: false })
    .range((safePage - 1) * INBOX_PAGE_SIZE, safePage * INBOX_PAGE_SIZE - 1);
  if (error && error.code !== "PGRST103") throw new Error(`Inkorgen kunde inte hämtas (${error.code}).`);
  let total = count;
  if (error?.code === "PGRST103" && total == null) {
    const counted = await query(true);
    if (counted.error) throw new Error(`Inkorgens antal kunde inte hämtas (${counted.error.code}).`);
    total = counted.count;
  }
  return { items: (data ?? []) as unknown as InboxItem[], total: total ?? 0 };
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
