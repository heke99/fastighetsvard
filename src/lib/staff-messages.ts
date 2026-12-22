import { hasPermission } from "@/lib/permissions";

// Only organization-wide grants are available to the staff broadcast route.
// messages:* authorizes optional messages but cannot override opt-outs.
export function canSendOperationalNotice(permissions: string[]) {
  return hasPermission(permissions, "messages", "read")
    && hasPermission(permissions, "messages", "create")
    && (permissions.includes("*") || permissions.includes("messages:operational"));
}

export interface StaffMessageDraft { propertyId: string; buildingId?: string; subject: string; body: string; important: boolean }
export interface StaffMessagePreview {
  propertyName: string;
  buildingName?: string | null;
  recipientCount: number;
  reachableCount: number;
  emailCount: number;
  excludedByPreference: number;
  recipientPage: number;
  recipients: { name: string; activeAccount: boolean }[];
  snapshot: string;
  draft: StaffMessageDraft;
}
export interface StaffMessageReceipt { batchId: string; recipientCount: number; channel: "IN_APP"; createdAt: string }
export interface StaffMessageFormState {
  status: "idle" | "preview" | "error" | "success";
  message?: string;
  preview?: StaffMessagePreview;
  receipt?: StaffMessageReceipt;
}
export interface StaffMessageHistoryItem {
  id: string; subject: string; body: string; isImportant: boolean; recipientCount: number;
  reachableAtSend: number | null; emailAtSend: number | null;
  createdAt: string; propertyName: string; buildingName?: string | null; storedCount: number; readCount: number; reachableCount: number; manualFollowUpCount: number; actorName: string;
}

export const STAFF_MESSAGE_TEMPLATES = [
  { id: "maintenance", label: "Planerat underhåll", subject: "Information om planerat underhåll", body: "Vi planerar följande arbete i fastigheten: {{beskriv arbetet}}.\n\nTid: {{datum och tid}}.\nDet här behöver du som boende känna till: {{påverkan och eventuellt tillträde}}.\n\nVid frågor kontaktar du {{kontaktväg}}." },
  { id: "interruption", label: "Driftstörning", subject: "Information om driftstörning", body: "Vi har information om en driftstörning som berör {{berörda utrymmen eller tjänster}}.\n\nAktuellt läge: {{beskriv läget}}.\nNästa uppdatering: {{tid eller kontaktväg}}.\n\nVid frågor kontaktar du {{kontaktväg}}." },
  { id: "shared", label: "Gemensamma utrymmen", subject: "Information om gemensamma utrymmen", body: "Det här gäller de gemensamma utrymmena i fastigheten:\n\n{{information till de boende}}\n\nVid frågor kontaktar du {{kontaktväg}}." },
] as const;

export function sameStaffMessageDraft(left: StaffMessageDraft, right: StaffMessageDraft) {
  return left.propertyId === right.propertyId && (left.buildingId || "") === (right.buildingId || "") && left.subject.trim() === right.subject.trim()
    && left.body.trim() === right.body.trim() && left.important === right.important;
}

export function hasUnfilledMessageTemplate(value: string) { return /\{\{|\}\}/.test(value); }
