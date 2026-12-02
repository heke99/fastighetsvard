import type { WorkOrderStatus } from "@/lib/database-types";

export const WORK_ORDER_LABELS: Record<WorkOrderStatus, string> = {
  CREATED: "Skapad", OFFERED: "Erbjuden", ACCEPTED: "Accepterad", REJECTED: "Avvisad",
  BOOKED: "Bokad", IN_PROGRESS: "Pågår", DONE: "Klar för kontroll", APPROVED: "Godkänd",
  INVOICED: "Fakturerad", CANCELLED: "Avbruten",
};

export const WORK_ORDER_ACTION_LABELS: Record<WorkOrderStatus, string> = {
  CREATED: "Skapa", OFFERED: "Erbjud till entreprenör", ACCEPTED: "Acceptera uppdraget",
  REJECTED: "Avvisa uppdraget", BOOKED: "Boka tid", IN_PROGRESS: "Påbörja arbete",
  DONE: "Skicka färdigrapport", APPROVED: "Godkänn arbetet", INVOICED: "Markera som fakturerad",
  CANCELLED: "Avbryt arbetsordern",
};

export const WORK_ORDER_PRIORITIES = { LOW: "Låg", NORMAL: "Normal", HIGH: "Hög", URGENT: "Akut" } as const;
// Matches the dashboard's urgent queue. Finished reports and approved jobs have their own filters.
export const ACTIVE_WORK_ORDER_STATUSES: WorkOrderStatus[] = ["CREATED", "OFFERED", "ACCEPTED", "REJECTED", "BOOKED", "IN_PROGRESS"];
export const SCHEDULED_WORK_ORDER_STATUSES: WorkOrderStatus[] = ["CREATED", "OFFERED", "ACCEPTED", "BOOKED", "IN_PROGRESS"];
export const NEW_WORK_ORDER_STATUSES: WorkOrderStatus[] = ["CREATED", "OFFERED", "ACCEPTED"];
export const COMPLETED_WORK_ORDER_STATUSES: WorkOrderStatus[] = ["DONE", "APPROVED", "INVOICED", "CANCELLED"];

export type WorkOrderFilters = {
  status: "active" | "all" | "new" | "completed" | "invoiced_missing_reference" | WorkOrderStatus;
  query: string;
  supplierId: string;
  schedule: "all" | "overdue" | "upcoming" | "unscheduled";
  priority: keyof typeof WORK_ORDER_PRIORITIES | "";
  sort: "priority" | "oldest" | "scheduled";
};

type Params = Record<string, string | string[] | undefined>;
const scalar = (value: string | string[] | undefined) => typeof value === "string" ? value : "";
export const workspaceRecordId = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value);

export function parseWorkOrderFilters(params: Params, contractor = false): WorkOrderFilters {
  const status = scalar(params.status);
  const schedule = scalar(params.tid);
  const priority = scalar(params.prio) || scalar(params.prioritet);
  const supplier = scalar(params.entreprenor);
  const sort = scalar(params.sort);
  return {
    status: status === "all" || status === "new" || status === "completed" || (!contractor && status === "invoiced_missing_reference") || Object.hasOwn(WORK_ORDER_LABELS, status) ? status as WorkOrderFilters["status"] : "active",
    query: scalar(params.q).trim().slice(0, 120),
    supplierId: !contractor && (supplier === "internal" || workspaceRecordId(supplier)) ? supplier : "",
    schedule: schedule === "overdue" || schedule === "upcoming" || schedule === "unscheduled" ? schedule : "all",
    priority: Object.hasOwn(WORK_ORDER_PRIORITIES, priority) ? priority as WorkOrderFilters["priority"] : "",
    sort: sort === "oldest" || sort === "scheduled" ? sort : "priority",
  };
}

export function workOrderFilterQuery(filters: WorkOrderFilters): Record<string, string> {
  return {
    status: filters.status,
    ...(filters.query ? { q: filters.query } : {}),
    ...(filters.supplierId ? { entreprenor: filters.supplierId } : {}),
    ...(filters.schedule !== "all" ? { tid: filters.schedule } : {}),
    ...(filters.priority ? { prio: filters.priority } : {}),
    ...(filters.sort !== "priority" ? { sort: filters.sort } : {}),
  };
}

export function isWorkOrderScheduleOverdue(status: WorkOrderStatus, scheduledAt: string | null, now = Date.now()) {
  if (!scheduledAt || !SCHEDULED_WORK_ORDER_STATUSES.includes(status)) return false;
  const timestamp = Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(scheduledAt) ? scheduledAt : `${scheduledAt}Z`);
  return Number.isFinite(timestamp) && timestamp < now;
}
