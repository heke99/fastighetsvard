"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { parseWorkReport } from "@/lib/work-report";
import { parseStockholmDateTime } from "@/lib/stockholm-time";
import { changeWorkOrderStatus } from "@/lib/services/maintenance";
import type { WorkOrderStatus } from "@/lib/database-types";
import { isContractorAccount } from "@/lib/role-routing";
import { WORK_ORDER_LABELS, workspaceRecordId } from "@/lib/work-order-workspace";

export interface ContractorFormState {
  status: "idle" | "error" | "success";
  message?: string;
}

const ALLOWED: WorkOrderStatus[] = ["ACCEPTED", "REJECTED", "BOOKED", "IN_PROGRESS", "DONE"];

export async function contractorWorkOrderAction(
  _prev: ContractorFormState,
  formData: FormData
): Promise<ContractorFormState> {
  const user = await getCurrentUser();
  if (!user?.supplierId || !user.organizationId || !isContractorAccount(user.roleSlugs)) {
    return { status: "error", message: "Inloggning som entreprenör krävs." };
  }
  const workOrderId = String(formData.get("workOrderId") ?? "");
  const toStatus = String(formData.get("toStatus") ?? "") as WorkOrderStatus;
  const expectedStatus = String(formData.get("expectedStatus") ?? "") as WorkOrderStatus;
  if (!workspaceRecordId(workOrderId) || !ALLOWED.includes(toStatus) || !Object.hasOwn(WORK_ORDER_LABELS, expectedStatus)) {
    return { status: "error", message: "Otillåten åtgärd." };
  }


  const scheduledAt = formData.get("scheduledAt");

  try {
    const report = toStatus === "DONE" ? { ...parseWorkReport(formData), replaceReport: formData.get("confirmReport") === "yes" } : {};
    // supplierId skickas med: backend begränsar till entreprenörens egna order.
    await changeWorkOrderStatus(user.organizationId, workOrderId, toStatus, {
      actorUserId: user.id,
      expectedReviewVersion: Number(formData.get("expectedReviewVersion")) || undefined,
      expectedScheduledAt: String(formData.get("expectedScheduledAt") ?? "") || undefined,
      expectedStatus,
      supplierId: user.supplierId,
      ...report,
      scheduledAt: parseStockholmDateTime(scheduledAt),
    });
  } catch (e) {
    return { status: "error", message: e instanceof Error ? e.message : "Åtgärden misslyckades." };
  }
  revalidatePath("/entreprenor");
  revalidatePath("/admin/arbetsorder");
  revalidatePath("/admin/felanmalan");
  revalidatePath("/mina-sidor/felanmalan", "layout");
  return { status: "success", message: "Arbetsordern uppdaterades." };
}
