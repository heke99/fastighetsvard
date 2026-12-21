"use client";

import { WorkOrderActions, type SavedWorkReport } from "@/components/admin/WorkOrderActions";
import type { WorkOrderStatus } from "@/lib/database-types";
import { contractorWorkOrderAction } from "./actions";

export function ContractorWorkOrderActions({ workOrderId, status, scheduledAt, reviewVersion, report }: { workOrderId: string; status: WorkOrderStatus; scheduledAt?: string | null; reviewVersion?: number; report?: SavedWorkReport }) {
  return <WorkOrderActions id={workOrderId} status={status} scheduledAt={scheduledAt} reviewVersion={reviewVersion} report={report} action={contractorWorkOrderAction} contractor />;
}
