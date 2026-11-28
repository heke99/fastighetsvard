"use client";

import { WorkOrderActions } from "@/components/admin/WorkOrderActions";
import type { WorkOrderStatus } from "@/lib/database-types";
import { contractorWorkOrderAction } from "./actions";

export function ContractorWorkOrderActions({ workOrderId, status }: { workOrderId: string; status: WorkOrderStatus }) {
  return <WorkOrderActions id={workOrderId} status={status} action={contractorWorkOrderAction} contractor />;
}
