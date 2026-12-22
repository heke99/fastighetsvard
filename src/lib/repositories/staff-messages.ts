import "server-only";
import { requirePermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { readAllRelationRows, RELATION_PAGE_SIZE } from "@/lib/repositories/relation-pagination";
import { parsePageSize } from "@/lib/pagination";
import { canSendOperationalNotice } from "@/lib/staff-messages";
import type { StaffMessageDraft, StaffMessageHistoryItem, StaffMessagePreview, StaffMessageReceipt } from "@/lib/staff-messages";

export class StaffMessageError extends Error {
  constructor(message: string, public requiresPreview = false) { super(message); }
}

function fail(error: { code?: string; message?: string }): never {
  if (error.code === "PT409") throw new StaffMessageError("Meddelandet eller mottagarna har ändrats sedan förhandsgranskningen. Granska utskicket på nytt innan du skickar.", true);
  if (error.code === "42501") throw new StaffMessageError("Behörighet saknas. Logga in igen om sessionen har gått ut.", true);
  if (error.code === "P0002") throw new StaffMessageError("Fastigheten eller byggnaden är inte tillgänglig. Välj målgruppen igen.", true);
  if (error.message?.includes("staff_message_no_recipients")) throw new StaffMessageError("Det finns inga aktuella mottagare för utskicket.", true);
  if (error.code === "23505") throw new StaffMessageError("Utskicket har redan använts för ett annat innehåll. Öppna ett nytt meddelande.", true);
  throw new StaffMessageError("Utskicket kunde inte bekräftas. Dina uppgifter finns kvar. Kontrollera utskickshistoriken innan du försöker igen.");
}

export async function staffMessagePropertyChoices() {
  const actor = await requirePermission("messages", "create");
  if (!actor.organizationId) throw new Error("Organisation saknas.");
  const result = await readAllRelationRows(afterId => {
    const query = createAdminClient().from("Property").select("id,name,address,city")
      .eq("organizationId", actor.organizationId!).order("id").limit(RELATION_PAGE_SIZE);
    return afterId === null ? query : query.gt("id", afterId);
  });
  if (result.error) throw new Error("Fastigheterna kunde inte läsas.");
  const buildings = await readAllRelationRows(afterId => {
    const query = createAdminClient().from("Building").select("id,propertyId,name,address")
      .eq("organizationId", actor.organizationId!).order("id").limit(RELATION_PAGE_SIZE);
    return afterId === null ? query : query.gt("id", afterId);
  });
  if (buildings.error) throw new Error("Byggnaderna kunde inte läsas.");
  const byProperty = new Map<string, NonNullable<typeof buildings.data>>();
  for (const building of buildings.data ?? []) {
    const items = byProperty.get(building.propertyId) ?? [];
    items.push(building);
    byProperty.set(building.propertyId, items);
  }
  return (result.data ?? []).map(property => ({
    ...property, buildings: (byProperty.get(property.id) ?? []).sort((left, right) => left.name.localeCompare(right.name, "sv")),
  })).sort((left, right) => left.name.localeCompare(right.name, "sv"));
}

export async function previewStaffMessage(draft: StaffMessageDraft, recipientPage = 1): Promise<StaffMessagePreview> {
  const actor = await requirePermission("messages", "create");
  if (draft.important && !canSendOperationalNotice(actor.permissions)) {
    throw new StaffMessageError("Du saknar behörighet för viktiga driftsmeddelanden.", true);
  }
  const client = await createServerSupabaseClient();
  const result = await client.rpc("preview_current_staff_message", { p_property_id: draft.propertyId, p_important: draft.important, p_page: recipientPage,
    p_building_id: draft.buildingId ?? null, p_subject: draft.subject, p_body: draft.body });
  if (result.error) fail(result.error);
  return { ...result.data, draft } as StaffMessagePreview;
}

export async function sendStaffMessage(draft: StaffMessageDraft, snapshot: string, operationId: string): Promise<StaffMessageReceipt> {
  const actor = await requirePermission("messages", "create");
  if (draft.important && !canSendOperationalNotice(actor.permissions)) {
    throw new StaffMessageError("Du saknar behörighet för viktiga driftsmeddelanden.", true);
  }
  const client = await createServerSupabaseClient();
  const result = await client.rpc("send_current_staff_message", {
    p_property_id: draft.propertyId, p_subject: draft.subject, p_body: draft.body, p_important: draft.important,
    p_snapshot: snapshot, p_operation_id: operationId,
    ...(draft.buildingId ? { p_building_id: draft.buildingId } : {}),
  });
  if (result.error) fail(result.error);
  return result.data as StaffMessageReceipt;
}

export async function staffMessageHistory(page: number, pageSize: number): Promise<{ items: StaffMessageHistoryItem[]; total: number }> {
  await requirePermission("messages", "read");
  const size = parsePageSize(pageSize);
  const safePage = Number.isSafeInteger(page) && page > 0 && page * size <= 2_147_483_647 ? page : 1;
  const client = await createServerSupabaseClient();
  const result = await client.rpc("current_staff_message_history", { p_offset: (safePage - 1) * size, p_limit: size });
  if (result.error) throw new Error("Utskickshistoriken kunde inte läsas.");
  return result.data as { items: StaffMessageHistoryItem[]; total: number };
}
