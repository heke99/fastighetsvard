"use server";

import { requirePermission, requireStaff } from "@/lib/auth";
import { workspaceRecordId } from "@/lib/work-order-workspace";
import { maintenanceCalendarDay, parseMaintenanceDueDate, type MaintenanceDueFormState, type MaintenanceReadState } from "@/lib/maintenance-staff-state";
import { acknowledgeMaintenanceSnapshot, MaintenanceStaffStateError, setMaintenanceServiceDueDate } from "@/lib/repositories/maintenance-staff-state";

export async function markVisibleMaintenanceCommunication(requestId: string, commentIds: string[], initialSnapshot: string | null): Promise<MaintenanceReadState> {
  try {
    await requireStaff();
    const user = await requirePermission("maintenance", "read");
    if (!user.organizationId || !workspaceRecordId(requestId) || !Array.isArray(commentIds) || commentIds.length > 50
      || commentIds.some(id => !workspaceRecordId(id)) || new Set(commentIds).size !== commentIds.length
      || (initialSnapshot !== null && !/^[a-f0-9]{32}$/.test(initialSnapshot))) {
      return { status: "error", message: "Den visade kommunikationen kunde inte verifieras." };
    }
    // A personal receipt must not refresh unrelated, possibly unsent forms.
    // Native list/detail navigation reads the current queue when requested.
    await acknowledgeMaintenanceSnapshot(requestId, commentIds, initialSnapshot);
    return { status: "success" };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Läsmarkeringen kunde inte sparas.", requiresReload: error instanceof MaintenanceStaffStateError && error.requiresReload };
  }
}

export async function setMaintenanceServiceDueDateAction(_previous: MaintenanceDueFormState, formData: FormData): Promise<MaintenanceDueFormState> {
  try {
    await requireStaff();
    await requirePermission("maintenance", "read");
    const user = await requirePermission("maintenance", "update");
    const requestId = formData.get("requestId");
    const dueDate = parseMaintenanceDueDate(formData.get("serviceDueDate"));
    const version = formData.get("expectedVersion");
    if (!user.organizationId || !workspaceRecordId(requestId) || dueDate === undefined
      || typeof version !== "string" || !/^(0|[1-9]\d{0,9})$/.test(version) || Number(version) > 2_147_483_647) {
      return { status: "error", message: "Ange ett giltigt kalenderdatum och ladda om om ärendets version saknas." };
    }
    const saved = await setMaintenanceServiceDueDate(requestId, dueDate, Number(version));
    // This dynamic workspace reads fresh data on navigation. Return the exact
    // receipt without binding form completion to a whole-page Flight refresh:
    // that transition can remain pending and also surrounds other unsent forms.
    return { status: "success", message: saved.serviceDueDate ? `Servicefristen sparades: ${saved.serviceDueDate}.` : "Servicefristen togs bort.", ...saved, serviceDueToday: maintenanceCalendarDay() };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Servicefristen kunde inte sparas.", requiresReload: error instanceof MaintenanceStaffStateError && error.requiresReload };
  }
}
