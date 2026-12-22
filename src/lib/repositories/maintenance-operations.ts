import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type {
  MaintenancePriority,
  MaintenanceStatus,
  WorkOrderStatus,
} from "@/lib/database-types";

const messages: Record<string, string> = {
  maintenance_work_order_exists: "En arbetsorder finns redan för felanmälan. Ladda om för att öppna den.",
  maintenance_guest_location_required: "Bekräfta platsen för felanmälan innan du skapar en arbetsorder.",
  idempotency_key_reused_with_different_request: "Det här försöket har redan skapat en arbetsorder med andra uppgifter. Ladda om ärendet.",
  maintenance_open_orders: "Avsluta eller avbryt kvarvarande arbetsorder innan ärendet avslutas.",
  maintenance_follow_up_manager_required: "En förvaltare behöver hantera den boendes begäran om återöppning.",
  maintenance_reopen_first: "Återöppna först felanmälan och ange varför arbetet ska fortsätta.",
  maintenance_work_order_closed: "En arbetsorder kan inte skapas för ett avslutat eller avvisat ärende.",
  work_order_schedule_required: "Ange datum och tid för bokningen.",
  work_order_supplier_required: "Välj entreprenör innan arbetsordern erbjuds.",
  maintenance_unit_not_found: "Objektet hittades inte.",
  maintenance_property_not_found: "Fastigheten hittades inte.",
  maintenance_person_not_found: "Personen hittades inte.",
  maintenance_operation_conflict: "En tidigare felanmälan har andra uppgifter. Öppna dina felanmälningar för att kontrollera att den är sparad.",
  maintenance_request_not_found: "Felanmälan hittades inte.",
  supplier_not_found: "Entreprenören hittades inte.",
  work_order_not_found: "Arbetsordern hittades inte.",
  optimistic_lock_conflict: "Uppgifterna har ändrats. Ladda om och försök igen.",
  invalid_maintenance_transition: "Felanmälans statusövergång är inte tillåten.",
  invalid_work_order_transition: "Arbetsorderns statusövergång är inte tillåten.",
  supplier_status_forbidden: "Entreprenörer kan inte sätta denna status.",
};

async function command<T>(name: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await createAdminClient().rpc(name, params);
  if (error) {
    const combined = `${error.message} ${error.details ?? ""} ${error.hint ?? ""}`;
    const key = Object.keys(messages).find((candidate) => combined.includes(candidate));
    throw new Error(key ? messages[key] : error.message, { cause: key });
  }
  return data as T;
}

export function createMaintenanceRequestCommand(input: {
  organizationId: string;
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
  actorUserId?: string;
  operationId?: string;
  apiOperation?: { keyId: string; key: string; requestHash: string };
}) {
  const { organizationId, personId, operationId, apiOperation, ...payload } = input;
  if (apiOperation) {
    return command<Record<string, any>>("create_api_maintenance_request", {
      p_organization_id: organizationId,
      p_api_key_id: apiOperation.keyId,
      p_idempotency_key: apiOperation.key,
      p_request_hash: apiOperation.requestHash,
      p_payload: payload,
      p_transactional_webhook: true,
    });
  }
  if (operationId) {
    if (!personId) throw new Error("Felanmälan saknar anmälare.");
    return command<Record<string, any>>("create_portal_maintenance_request", {
      p_organization_id: organizationId,
      p_person_id: personId,
      p_operation_id: operationId,
      p_payload: { ...payload, discoveredAt: payload.discoveredAt?.toISOString() },
      p_transactional_webhook: true,
    });
  }
  return command<Record<string, any>>("create_maintenance_request", {
    p_organization_id: input.organizationId,
    p_property_id: input.propertyId ?? null,
    p_unit_id: input.unitId ?? null,
    p_person_id: input.personId ?? null,
    p_category: input.category,
    p_subcategory: input.subcategory ?? null,
    p_room: input.room ?? null,
    p_title: input.title,
    p_description: input.description,
    p_priority: input.priority ?? "NORMAL",
    p_discovered_at: input.discoveredAt?.toISOString() ?? null,
    p_contact_phone: input.contactPhone ?? null,
    p_preferred_time: input.preferredTime ?? null,
    p_master_key_allowed: input.masterKeyAllowed ?? false,
    p_pets_in_home: input.petsInHome ?? false,
    p_is_emergency: input.isEmergency ?? false,
    p_actor_user_id: input.actorUserId ?? null,
  });
}

export function changeMaintenanceStatusCommand(input: {
  organizationId: string;
  requestId: string;
  expectedStatus?: MaintenanceStatus;
  toStatus: MaintenanceStatus;
  comment?: string;
  actorUserId?: string;
}) {
  return command<Record<string, any>>("change_maintenance_status", {
    p_organization_id: input.organizationId,
    p_request_id: input.requestId,
    p_expected_status: input.expectedStatus ?? null,
    p_to_status: input.toStatus,
    p_comment: input.comment ?? null,
    p_actor_user_id: input.actorUserId ?? null,
    p_transactional_notifications: true,
  });
}

export async function createWorkOrderCommand(input: {
  organizationId: string;
  operationId?: string;
  requestId?: string;
  supplierId?: string;
  assigneeUserId?: string;
  title: string;
  description: string;
  priority?: MaintenancePriority;
  accessInfo?: string;
  scheduledAt?: Date;
  actorUserId?: string;
}) {
  const receipt = input.requestId && input.operationId
    ? await createCurrentMaintenanceWorkOrder(input.requestId, input.operationId, input)
    : await command<Record<string, any>>(input.requestId ? "assign_maintenance_work_order" : "create_work_order", {
    p_organization_id: input.organizationId,
    p_request_id: input.requestId ?? null,
    p_supplier_id: input.supplierId ?? null,
    p_assignee_user_id: input.assigneeUserId ?? null,
    p_title: input.title,
    p_description: input.description,
    p_priority: input.priority ?? "NORMAL",
    p_access_info: input.accessInfo ?? null,
    p_scheduled_at: input.scheduledAt?.toISOString() ?? null,
    p_actor_user_id: input.actorUserId ?? null,
  });
  if (!receipt || typeof receipt.id !== "string" || !receipt.id || !Number.isSafeInteger(receipt.orderNumber) || receipt.orderNumber < 1 || typeof receipt.status !== "string") {
    throw new Error("Arbetsorderns skapande kunde inte bekräftas. Kontrollera felanmälan innan du försöker igen.");
  }
  return receipt;
}

async function createCurrentMaintenanceWorkOrder(requestId: string, operationId: string, input: {
  supplierId?: string; title: string; description: string; priority?: MaintenancePriority;
  accessInfo?: string; scheduledAt?: Date;
}) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("create_current_maintenance_work_order", {
    p_request_id: requestId,
    p_supplier_id: input.supplierId ?? null,
    p_title: input.title,
    p_description: input.description,
    p_priority: input.priority ?? "NORMAL",
    p_access_info: input.accessInfo ?? null,
    p_scheduled_at: input.scheduledAt?.toISOString() ?? null,
    p_operation_id: operationId,
  });
  if (error) {
    const key = Object.keys(messages).find(candidate => error.message.includes(candidate));
    throw new Error(key ? messages[key] : "Arbetsorderns skapande kunde inte bekräftas. Försök igen med samma uppgifter.");
  }
  return data;
}

export async function changeWorkOrderStatusCommand(input: {
  organizationId: string;
  workOrderId: string;
  expectedStatus?: WorkOrderStatus;
  toStatus: WorkOrderStatus;
  actorUserId?: string;
  supplierId?: string;
  offeredSupplierId?: string;
  replaceReport?: boolean;
  timeReported?: number;
  materialsUsed?: string;
  cost?: number;
  notes?: string;
  scheduledAt?: Date;
  expectedScheduledAt?: string;
  expectedReviewVersion?: number;
}) {
  if (input.toStatus === "BOOKED" && (!input.scheduledAt || !Number.isFinite(input.scheduledAt.getTime()) || input.scheduledAt.getTime() <= Date.now())) {
    throw new Error(messages.work_order_schedule_required);
  }
  if (!input.expectedStatus ||
    (["DONE", "BOOKED"].includes(input.expectedStatus) &&
      (!Number.isSafeInteger(input.expectedReviewVersion) || Number(input.expectedReviewVersion) < 1)) ||
    (input.expectedStatus === "BOOKED" && !input.expectedScheduledAt)) {
    throw new Error(messages.optimistic_lock_conflict);
  }
  const receipt = await command<Record<string, any>>("change_work_order_status", {
    p_expected_scheduled_at: input.expectedScheduledAt || null,
    p_expected_review_version: input.expectedReviewVersion ?? null,
    p_replace_report: input.replaceReport === true,
    p_transactional_notifications: true,
    p_organization_id: input.organizationId,
    p_work_order_id: input.workOrderId,
    p_expected_status: input.expectedStatus ?? null,
    p_to_status: input.toStatus,
    p_actor_user_id: input.actorUserId ?? null,
    p_supplier_id: input.supplierId ?? null,
    p_time_reported: input.timeReported ?? null,
    p_materials_used: input.materialsUsed ?? null,
    p_cost: input.cost ?? null,
    p_notes: input.notes ?? null,
    p_offered_supplier_id: input.offeredSupplierId ?? null,
    p_scheduled_at: input.scheduledAt?.toISOString() ?? null,
  });
  if (!receipt || receipt.id !== input.workOrderId || receipt.status !== input.toStatus) {
    throw new Error("Arbetsorderns status kunde inte bekräftas. Kontrollera aktuell status innan du försöker igen.");
  }
  return receipt;
}


export async function invoiceWorkOrderCommand(workOrderId: string, expectedStatus: WorkOrderStatus, reference: string) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("current_staff_invoice_work_order", {
    p_work_order_id: workOrderId, p_expected_status: expectedStatus, p_reference: reference,
  });
  if (error?.code === "42501") throw new Error("Du saknar behörighet att registrera fakturaunderlaget.");
  if (error?.code === "22023") throw new Error("Ange en fakturareferens på högst 120 tecken.");
  if (error?.code === "PT409") throw new Error(messages.optimistic_lock_conflict);
  if (error?.code === "P0002") throw new Error(messages.work_order_not_found);
  if (error || data?.id !== workOrderId || data.status !== "INVOICED") throw new Error("Fakturaunderlaget kunde inte bekräftas. Försök igen med samma referens.");
}
