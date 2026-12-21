import {
  changeMaintenanceStatusCommand,
  changeWorkOrderStatusCommand,
  createMaintenanceRequestCommand,
  createWorkOrderCommand,
} from "@/lib/repositories/maintenance-operations";
import { dispatchEvent } from "@/lib/services/webhooks";
import type {
  MaintenancePriority,
  MaintenanceStatus,
  WorkOrderStatus,
} from "@/lib/database-types";

export interface MaintenanceRequestInput {
  operationId?: string;
  apiOperation?: { keyId: string; key: string; requestHash: string };
  propertyId?: string;
  unitId?: string;
  personId?: string;
  category: string;
  subcategory?: string;
  room?: string;
  title: string;
  description: string;
  priority?: MaintenancePriority;
  discoveredAt?: Date;
  contactPhone?: string;
  preferredTime?: string;
  masterKeyAllowed?: boolean;
  petsInHome?: boolean;
  isEmergency?: boolean;
}

async function runPostCommitEffects(
  effects: Array<{ label: string; task: Promise<unknown> }>
): Promise<void> {
  const results = await Promise.allSettled(effects.map((effect) => effect.task));
  results.forEach((result, index) => {
    if (result.status === "rejected") {
      console.error(`FaddeBo maintenance ${effects[index]?.label ?? "side effect"} failed`, result.reason);
    }
  });
}

export async function createMaintenanceRequest(
  organizationId: string,
  input: MaintenanceRequestInput,
  actorUserId?: string
) {
  const request = await createMaintenanceRequestCommand({
    organizationId,
    ...input,
    actorUserId,
  });
  if (input.apiOperation || input.operationId || request.replayed) return request;
  await runPostCommitEffects([
    {
      label: "created webhook",
      task: dispatchEvent(organizationId, "maintenance_request.created", {
        maintenanceRequestId: request.id,
        requestNumber: request.requestNumber,
        title: request.title,
      }),
    },
  ]);
  return request;
}

export async function changeMaintenanceStatus(
  organizationId: string,
  requestId: string,
  toStatus: MaintenanceStatus,
  opts: {
    comment?: string;
    actorUserId?: string;
    expectedStatus?: MaintenanceStatus;
  } = {}
) {
  return changeMaintenanceStatusCommand({
    organizationId,
    requestId,
    expectedStatus: opts.expectedStatus,
    toStatus,
    comment: opts.comment,
    actorUserId: opts.actorUserId,
  });
}

export interface WorkOrderInput {
  operationId?: string;
  requestId?: string;
  supplierId?: string;
  assigneeUserId?: string;
  title: string;
  description: string;
  priority?: MaintenancePriority;
  accessInfo?: string;
  scheduledAt?: Date;
}

export async function createWorkOrder(
  organizationId: string,
  input: WorkOrderInput,
  actorUserId?: string
) {
  return createWorkOrderCommand({ organizationId, ...input, actorUserId });
}

export async function changeWorkOrderStatus(
  organizationId: string,
  workOrderId: string,
  toStatus: WorkOrderStatus,
  opts: {
    actorUserId?: string;
    supplierId?: string;
    offeredSupplierId?: string;
    expectedStatus?: WorkOrderStatus;
    replaceReport?: boolean;
    timeReported?: number;
    materialsUsed?: string;
    cost?: number;
    notes?: string;
    scheduledAt?: Date;
    expectedScheduledAt?: string;
    expectedReviewVersion?: number;
  } = {}
) {
  return changeWorkOrderStatusCommand({
    organizationId,
    workOrderId,
    expectedStatus: opts.expectedStatus,
    toStatus,
    actorUserId: opts.actorUserId,
    supplierId: opts.supplierId,
    offeredSupplierId: opts.offeredSupplierId,
    replaceReport: opts.replaceReport,
    timeReported: opts.timeReported,
    materialsUsed: opts.materialsUsed,
    cost: opts.cost,
    notes: opts.notes,
    scheduledAt: opts.scheduledAt,
    expectedScheduledAt: opts.expectedScheduledAt,
    expectedReviewVersion: opts.expectedReviewVersion,
  });
}
