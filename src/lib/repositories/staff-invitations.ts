import "server-only";
import { requirePermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAppUrl } from "@/lib/app-url";
import { audit } from "@/lib/audit";

/** Labels explain assigned scope; this does not grant access to property details. */
export async function staffPropertyLabels(organizationId: string, propertyIds: string[]) {
  const actor = await requirePermission("users", "read");
  if (actor.organizationId !== organizationId) throw new Error("Behörighet saknas.");
  const ids = [...new Set(propertyIds)].filter(Boolean);
  const labels = new Map<string, string>();
  for (let offset = 0; offset < ids.length; offset += 100) {
    const { data, error } = await createAdminClient().from("Property").select("id,name")
      .eq("organizationId", organizationId).in("id", ids.slice(offset, offset + 100));
    if (error) throw new Error("Fastighetsrollerna kunde inte läsas.");
    for (const property of data ?? []) labels.set(property.id, property.name);
  }
  return labels;
}

export async function resendStaffActivation(userId: string) {
  const actor = await requirePermission("users", "update");
  if (!actor.organizationId || !actor.roleSlugs.includes("superadmin")) throw new Error("En superadmin behöver skicka personalens aktiveringslänk igen.");
  const admin = createAdminClient();
  const { data: target, error } = await admin.from("User")
    .select("id,authUserId,email,isActive,emailVerifiedAt,staffDeactivatedAt,supplierId")
    .eq("id", userId).eq("organizationId", actor.organizationId).maybeSingle();
  if (error) throw new Error("Personalkontot kunde inte kontrolleras.");
  if (!target || !target.authUserId || target.isActive || target.emailVerifiedAt || target.staffDeactivatedAt || target.supplierId) throw new Error("Välj ett inbjudet personalkonto som ännu inte är aktiverat.");
  const { data: assignments, error: roleError } = await admin.from("UserRole")
    .select("role:Role!UserRole_roleId_fkey(slug,organizationId)").eq("userId", target.id);
  if (roleError) throw new Error("Personalrollen kunde inte kontrolleras.");
  const roles = (assignments ?? []).flatMap(item => Array.isArray(item.role) ? item.role : item.role ? [item.role] : []);
  if (!roles.some(role => role.slug !== "contractor" && (!role.organizationId || role.organizationId === actor.organizationId))) throw new Error("Kontot saknar en giltig personalroll.");
  const auth = await admin.auth.admin.getUserById(target.authUserId);
  const user = auth.data?.user;
  if (auth.error || !user || user.email?.toLowerCase() !== target.email.toLowerCase() || user.email_confirmed_at || !["staff_invitation", "bootstrap"].includes(user.user_metadata?.claim_mode)) throw new Error("Kontots inbjudan kunde inte verifieras. Ladda om sidan och kontrollera kontostatus.");
  const rate = await admin.rpc("consume_rate_limit", { p_scope: "staff_activation_resend", p_subject: `${actor.organizationId}:${target.id}`, p_limit: 3, p_window_seconds: 3600 });
  if (rate.error || !rate.data?.allowed) throw new Error("Aktiveringslänken har redan begärts flera gånger. Vänta en timme och försök sedan igen.");
  const sent = await admin.auth.admin.inviteUserByEmail(target.email, { redirectTo: `${getAppUrl()}/aterstall-losenord`, data: user.user_metadata });
  if (sent.error || sent.data.user?.id !== user.id) throw new Error("Aktiveringsutskicket kunde inte bekräftas. Kontrollera e-posttjänsten och kontots status innan du försöker igen.");
  await audit({ organizationId: actor.organizationId, userId: actor.id, action: "staff_activation_resent", entityType: "user", entityId: target.id });
}
