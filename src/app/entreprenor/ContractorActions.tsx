"use client";

import { WorkOrderActions } from "@/components/admin/WorkOrderActions";
import type { WorkOrderStatus } from "@/lib/database-types";
import { contractorWorkOrderAction } from "./actions";

export function ContractorWorkOrderActions({ workOrderId, status, scheduledAt }: { workOrderId: string; status: WorkOrderStatus; scheduledAt?: string | null }) {
  return <WorkOrderActions id={workOrderId} status={status} scheduledAt={scheduledAt} action={contractorWorkOrderAction} contractor />;
}
