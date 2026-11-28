"use server";

import { revalidatePath } from "next/cache";
import { requirePermission, requireStaff } from "@/lib/auth";
import { maintenanceTransitions } from "@/lib/state-machines";
import { changeMaintenanceStatus } from "@/lib/services/maintenance";
import { workspaceRecordId } from "@/lib/work-order-workspace";
import type { MaintenanceStatus } from "@/lib/database-types";
import type { AdminFormState } from "@/app/admin/actions";

export async function updateMaintenanceStatusAction(_previous: AdminFormState, formData: FormData): Promise<AdminFormState> {
  try {
    await requireStaff();
    const user = await requirePermission("maintenance", "update");
    const requestId = formData.get("requestId");
    const expectedStatus = String(formData.get("expectedStatus") ?? "") as MaintenanceStatus;
    const toStatus = String(formData.get("toStatus") ?? "") as MaintenanceStatus;
    const comment = String(formData.get("comment") ?? "").trim();
    if (!user.organizationId || !workspaceRecordId(requestId) || !Object.hasOwn(maintenanceTransitions, expectedStatus) || !maintenanceTransitions[expectedStatus].includes(toStatus)) {
      return { status: "error", message: "Åtgärden är inte tillåten. Ladda om ärendet och försök igen." };
    }
    if (comment.length > 4000) return { status: "error", message: "Kommentaren får vara högst 4 000 tecken." };
    if (["NEEDS_INFO", "REJECTED", "REOPENED"].includes(toStatus) && !comment) return { status: "error", message: "Beskriv vad som behöver kompletteras eller varför status ändras." };
    await changeMaintenanceStatus(user.organizationId, requestId, toStatus, { expectedStatus, actorUserId: user.id, comment: comment || undefined });
    revalidatePath("/admin/felanmalan");
    revalidatePath(`/mina-sidor/felanmalan/${encodeURIComponent(requestId)}`);
    revalidatePath("/mina-sidor/felanmalan");
    revalidatePath("/mina-sidor/meddelanden");
    return { status: "success", message: "Ärendets status uppdaterades." };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Status kunde inte uppdateras." };
  }
}
