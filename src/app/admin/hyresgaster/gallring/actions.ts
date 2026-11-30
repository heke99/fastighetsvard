"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { parseMaintenanceDueDate } from "@/lib/maintenance-staff-state";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AdminFormState } from "@/app/admin/actions";

export async function purgeMaintenanceDocument(_previous: AdminFormState, form: FormData): Promise<AdminFormState> {
  const user = await getCurrentUser();
  if (!user?.organizationId || !user.roleSlugs.includes("superadmin") ||
      !hasPermission(user.permissions, "persons", "read")) {
    return { status: "error", message: "Du saknar behörighet att gallra dokument." };
  }
  const id = form.get("id");
  if (form.get("confirm") !== "1" || typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
    return { status: "error", message: "Bekräfta att bilagan får gallras." };
  }

  const admin = createAdminClient();
  const input = { p_organization_id: user.organizationId, p_actor_user_id: user.id, p_document_id: id };
  const prepared = await admin.rpc("purge_retained_maintenance_document", { ...input, p_finish: false });
  const key = prepared.data;
  if (prepared.error || typeof key !== "string" || !key.startsWith(`${user.organizationId}/`) ||
      key.length > 1024 || key.split("/").length < 4 || key.split("/").some(part => !part || part === "." || part === "..") || /[\\\r\n\x00]/.test(key)) {
    return { status: "error", message: "Bilagan omfattas inte av gallringen eller är redan borttagen." };
  }

  // The SQL finish command independently verifies that the exact Storage object is absent.
  let removalFailed = false;
  try { removalFailed = Boolean((await admin.storage.from("maintenance-files").remove([key])).error); }
  catch { removalFailed = true; }
  const finished = await admin.rpc("purge_retained_maintenance_document", { ...input, p_finish: true });
  revalidatePath("/admin/hyresgaster/gallring");
  if (finished.error || finished.data !== null) {
    return { status: "error", message: removalFailed
      ? "Bilagan kunde inte tas bort ur fillagringen. Försök igen."
      : "Gallringen är påbörjad. Försök igen för att slutföra den." };
  }
  return { status: "success", message: "Bilagan och dokumentposten har gallrats." };
}

export async function purgeRetiredWebhookPayloads(_previous: AdminFormState, form: FormData): Promise<AdminFormState> {
  const user = await getCurrentUser();
  const before = form.get("before");
  if (!user?.organizationId || !user.roleSlugs.includes("superadmin") ||
      !hasPermission(user.permissions, "persons", "read") || form.get("confirm") !== "1" ||
      typeof before !== "string" || parseMaintenanceDueDate(before) !== before) {
    return { status: "error", message: "Välj ett brytdatum och bekräfta gallringen." };
  }
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("purge_retired_webhook_payloads", { p_before: before });
  if (error || typeof data !== "number" || !Number.isSafeInteger(data) || data < 0 || data > 500) {
    return { status: "error", message: "Gallringen kunde inte köras. Kontrollera datumet och försök igen." };
  }
  revalidatePath("/admin/hyresgaster/gallring");
  return { status: "success", message: `Innehållet gallrades i ${data} slutbehandlade leveranser.${data === 500 ? " Kör igen för att hantera fler." : ""}` };
}
