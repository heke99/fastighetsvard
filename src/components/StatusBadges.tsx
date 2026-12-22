import type {
  ContractStatus,
  ApplicationStatus,
  InvoiceStatus,
  MaintenanceStatus,
  WorkOrderStatus,
} from "@/lib/database-types";
import { getMaintenanceStatusLabel, type MaintenanceStatusAudience } from "@/lib/status-labels";

const contractLabels: Record<ContractStatus, [string, string]> = {
  DRAFT: ["Utkast", "bg-stone-100 text-stone-700"],
  INTERNAL_REVIEW: ["Intern granskning", "bg-stone-100 text-stone-700"],
  APPROVED: ["Godkänt", "bg-brand-50 text-brand-800"],
  SENT_FOR_SIGNING: ["Väntar på signering", "bg-accent-500/20 text-amber-900"],
  PARTIALLY_SIGNED: ["Delvis signerat", "bg-accent-500/20 text-amber-900"],
  SIGNED: ["Signerat", "bg-brand-50 text-brand-800"],
  ACTIVE: ["Aktivt", "bg-brand-100 text-brand-800"],
  TERMINATED: ["Uppsagt", "bg-orange-100 text-orange-800"],
  ENDED: ["Avslutat", "bg-stone-100 text-stone-600"],
  RESCINDED: ["Hävt", "bg-red-100 text-red-800"],
  ARCHIVED: ["Arkiverat", "bg-stone-100 text-stone-500"],
};

export const contractStatusText = (status: string) => contractLabels[status as ContractStatus]?.[0] ?? status;

export function ContractStatusBadge({ status }: { status: ContractStatus }) {
  const [label, cls] = contractLabels[status];
  return <span className={`badge ${cls}`}>{label}</span>;
}

const applicationLabels: Record<ApplicationStatus, [string, string]> = {
  DRAFT: ["Utkast", "bg-stone-100 text-stone-700"],
  SUBMITTED: ["Inskickad", "bg-brand-50 text-brand-800"],
  RECEIVED: ["Mottagen", "bg-brand-50 text-brand-800"],
  UNDER_REVIEW: ["Under granskning", "bg-brand-50 text-brand-800"],
  NEEDS_SUPPLEMENT: ["Komplettering krävs", "bg-accent-500/20 text-amber-900"],
  QUALIFIED: ["Kvalificerad", "bg-brand-100 text-brand-800"],
  NOT_QUALIFIED: ["Ej kvalificerad", "bg-red-100 text-red-800"],
  VIEWING_OFFERED: ["Visning erbjuden", "bg-brand-50 text-brand-800"],
  VIEWING_BOOKED: ["Visning bokad", "bg-brand-50 text-brand-800"],
  OFFER_SENT: ["Erbjudande skickat", "bg-accent-500/20 text-amber-900"],
  ACCEPTED: ["Accepterad", "bg-brand-100 text-brand-800"],
  DECLINED: ["Avböjd", "bg-stone-100 text-stone-600"],
  CONTRACT_SENT: ["Avtal skickat", "bg-accent-500/20 text-amber-900"],
  CONTRACT_SIGNED: ["Avtal signerat", "bg-brand-100 text-brand-800"],
  CLOSED: ["Avslutad", "bg-stone-100 text-stone-600"],
  WITHDRAWN: ["Återkallad", "bg-stone-100 text-stone-600"],
};

export const applicationStatusOptions = Object.entries(applicationLabels).map(([value, [label]]) => ({
  value: value as ApplicationStatus,
  label,
}));

export function ApplicationStatusBadge({ status }: { status: ApplicationStatus }) {
  const [label, cls] = applicationLabels[status];
  return <span className={`badge ${cls}`}>{label}</span>;
}

const invoiceLabels: Record<InvoiceStatus, [string, string]> = {
  DRAFT: ["Utkast", "bg-stone-100 text-stone-700"],
  SENT: ["Skickad", "bg-brand-50 text-brand-800"],
  PARTIALLY_PAID: ["Delbetald", "bg-accent-500/20 text-amber-900"],
  PAID: ["Betald", "bg-brand-100 text-brand-800"],
  OVERDUE: ["Förfallen", "bg-red-100 text-red-800"],
  REMINDED: ["Påmind", "bg-red-100 text-red-800"],
  COLLECTION: ["Inkasso", "bg-red-200 text-red-900"],
  CREDITED: ["Krediterad", "bg-stone-100 text-stone-600"],
  CANCELLED: ["Makulerad", "bg-stone-100 text-stone-500"],
  DISPUTED: ["Tvistig", "bg-orange-100 text-orange-800"],
};

export const invoiceStatusText = (status: string) => invoiceLabels[status as InvoiceStatus]?.[0] ?? status;

export function InvoiceStatusBadge({ status, credit, payable, remaining }: { status: InvoiceStatus; credit?: boolean; payable?: boolean; remaining?: number }) {
  if (credit) return <span className="badge bg-stone-100 text-stone-700">Kreditfaktura{status === "CANCELLED" ? " · Makulerad" : ""}</span>;
  if (payable === false && remaining !== undefined && !Number.isFinite(remaining)) {
    return <span className="badge bg-stone-100 text-stone-700">Saldo saknas</span>;
  }
  if (payable === false && remaining !== undefined && remaining <= 0 && !["PAID", "CANCELLED", "CREDITED", "DISPUTED", "DRAFT"].includes(status)) {
    return <span className="badge bg-stone-100 text-stone-700">Inget kvar att betala</span>;
  }
  if (payable && status === "SENT") return <span className="badge bg-brand-50 text-brand-800">Att betala</span>;
  const [label, cls] = invoiceLabels[status];
  return <span className={`badge ${cls}`}>{label}</span>;
}

const maintenanceClasses: Record<MaintenanceStatus, string> = {
  RECEIVED: "bg-brand-50 text-brand-800",
  CONFIRMED: "bg-brand-50 text-brand-800",
  ASSESSING: "bg-brand-50 text-brand-800",
  NEEDS_INFO: "bg-accent-500/20 text-amber-900",
  ASSIGNED: "bg-brand-50 text-brand-800",
  BOOKED: "bg-brand-50 text-brand-800",
  IN_PROGRESS: "bg-accent-500/20 text-amber-900",
  WAITING_TENANT: "bg-accent-500/20 text-amber-900",
  WAITING_CONTRACTOR: "bg-stone-100 text-stone-700",
  WAITING_MATERIAL: "bg-stone-100 text-stone-700",
  DONE: "bg-brand-100 text-brand-800",
  QUALITY_CHECK: "bg-brand-50 text-brand-800",
  CLOSED: "bg-stone-100 text-stone-600",
  REJECTED: "bg-red-100 text-red-800",
  REOPENED: "bg-orange-100 text-orange-800",
};

export function MaintenanceStatusBadge({ status, audience = "staff" }: {
  status: MaintenanceStatus;
  audience?: MaintenanceStatusAudience;
}) {
  return <span className={`badge ${maintenanceClasses[status]}`}>{getMaintenanceStatusLabel(status, audience)}</span>;
}

const workOrderLabels: Record<WorkOrderStatus, [string, string]> = {
  CREATED: ["Skapad", "bg-stone-100 text-stone-700"],
  OFFERED: ["Erbjuden", "bg-accent-500/20 text-amber-900"],
  ACCEPTED: ["Accepterad", "bg-brand-50 text-brand-800"],
  REJECTED: ["Avvisad", "bg-red-100 text-red-800"],
  BOOKED: ["Bokad", "bg-brand-50 text-brand-800"],
  IN_PROGRESS: ["Pågående", "bg-accent-500/20 text-amber-900"],
  DONE: ["Utförd", "bg-brand-100 text-brand-800"],
  APPROVED: ["Godkänd", "bg-brand-100 text-brand-800"],
  INVOICED: ["Fakturerad", "bg-stone-100 text-stone-600"],
  CANCELLED: ["Avbruten", "bg-stone-100 text-stone-500"],
};

export function WorkOrderStatusBadge({ status }: { status: WorkOrderStatus }) {
  const [label, cls] = workOrderLabels[status];
  return <span className={`badge ${cls}`}>{label}</span>;
}
