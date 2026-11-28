"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { parseWorkReport } from "@/lib/work-report";
import { parseStockholmDateTime } from "@/lib/stockholm-time";
import { changeWorkOrderStatus } from "@/lib/services/maintenance";
import type { WorkOrderStatus } from "@/lib/database-types";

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
  if (!user?.supplierId || !user.organizationId) {
    return { status: "error", message: "Inloggning som entreprenör krävs." };
  }
  const workOrderId = String(formData.get("workOrderId") ?? "");
  const toStatus = String(formData.get("toStatus") ?? "") as WorkOrderStatus;
  if (!ALLOWED.includes(toStatus)) {
    return { status: "error", message: "Otillåten åtgärd." };
  }


  const scheduledAt = formData.get("scheduledAt");

  try {
    const report = toStatus === "DONE" ? parseWorkReport(formData) : {};
    // supplierId skickas med: backend begränsar till entreprenörens egna order.
    await changeWorkOrderStatus(user.organizationId, workOrderId, toStatus, {
      actorUserId: user.id,
      expectedStatus: (String(formData.get("expectedStatus") ?? "") || undefined) as WorkOrderStatus | undefined,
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
