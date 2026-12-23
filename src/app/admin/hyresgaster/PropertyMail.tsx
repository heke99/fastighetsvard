import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { canSendOperationalNotice } from "@/lib/staff-messages";
import { listAdminPersons } from "@/lib/repositories/admin-records";
import { sendPropertyNotice, type Contact } from "@/lib/services/property-notice";
import { NoticeForm } from "./NoticeForm";

export function PropertyMail({ property, label, actor, search, page, size, contacts }: {
  property: string; label: string; actor: string; search?: string; page: number; size: number; contacts: Contact[];
}) {
  const expires = Date.now() + 30 * 60_000;
  // Next encrypts the original page selection in this server action's closure.
  async function send(form: FormData) {
    "use server";
    const user = await getCurrentUser({ onUnavailable: "throw" });
    if (!user?.organizationId || user.id !== actor || user.supplierId || Date.now() > expires ||
        !hasPermission(user.permissions, "persons", "read") || !hasPermission(user.permissions, "properties", "read") ||
        !canSendOperationalNotice(user.permissions)) return "Behörighet saknas eller sidan har gått ut. Ladda om.";
    const { persons } = await listAdminPersons(user.organizationId, search, (page-1)*size, size, false, property);
    const fresh = persons.map(p => ({id:p.id, name:p.firstName+" "+p.lastName, email:p.email, source:p.source}));
    return sendPropertyNotice(user.organizationId, actor, property, contacts, fresh, form);
  }
  return <NoticeForm label={label} send={send} contacts={contacts} />;
}
