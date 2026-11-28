export type AdminWorkspace = "owner" | "finance" | "operations" | "leasing" | "staff";

/** Presentation only: permissions remain the authority for all links and actions. */
export function adminWorkspace(roles: string[]): AdminWorkspace {
  if (roles.some(role => ["superadmin", "org-admin", "property-owner"].includes(role))) return "owner";
  if (roles.some(role => ["finance", "finance-manager", "finance-user"].includes(role))) return "finance";
  if (roles.some(role => ["maintenance-manager", "maintenance-agent", "caretaker", "facility-worker", "property-manager"].includes(role))) return "operations";
  if (roles.some(role => ["leasing-manager", "leasing-agent", "sales-manager", "customer-service"].includes(role))) return "leasing";
  return "staff";
}

export const workspaceLabels: Record<AdminWorkspace, string> = {
  owner: "Bestånd och verksamhet", finance: "Ekonomi och uppföljning", operations: "Dagens förvaltning",
  leasing: "Uthyrning och kundkontakt", staff: "Din arbetsyta",
};
