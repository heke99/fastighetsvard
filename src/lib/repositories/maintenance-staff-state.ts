import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export class MaintenanceStaffStateError extends Error {
  constructor(message: string, public requiresReload = false) { super(message); }
}

function commandError(error: { code?: string; message?: string }, operation: "read" | "due"): never {
  if (error.code === "PT409") throw new MaintenanceStaffStateError(operation === "due"
    ? "Servicefristen har ändrats av någon annan. Ditt datum finns kvar. Ladda om ärendet innan du ändrar igen."
    : "Anmälans innehåll har ändrats sedan det visades. Ladda om för att läsa den nya versionen.", true);
  if (error.code === "42501") throw new MaintenanceStaffStateError("Behörighet saknas eller den visade kommunikationen kunde inte verifieras.");
  if (error.code === "P0002") throw new MaintenanceStaffStateError("Felanmälan kunde inte hittas.");
  throw new MaintenanceStaffStateError(operation === "due" ? "Servicefristen kunde inte sparas. Försök igen." : "Läsmarkeringen kunde inte sparas. Dina olästa meddelanden finns kvar.");
}

export async function acknowledgeMaintenanceSnapshot(requestId: string, commentIds: string[], initialSnapshot: string | null) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("acknowledge_current_staff_maintenance", {
    p_request_id: requestId, p_comment_ids: commentIds, p_initial_snapshot: initialSnapshot,
  });
  if (error) commandError(error, "read");
  return Number(data);
}

export async function setMaintenanceServiceDueDate(requestId: string, dueDate: string | null, expectedVersion: number) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("set_current_staff_maintenance_due_date", {
    p_request_id: requestId, p_due_date: dueDate, p_expected_version: expectedVersion,
  });
  if (error) commandError(error, "due");
  return data as { serviceDueDate: string | null; serviceDueVersion: number };
}
