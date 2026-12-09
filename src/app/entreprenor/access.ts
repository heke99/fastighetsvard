import "server-only";
import { redirect } from "next/navigation";
import { getCurrentUserSession, loginHrefForRequest } from "@/lib/auth";
import { defaultDashboardForRoles, isContractorAccount } from "@/lib/role-routing";

export async function getContractorWorkspaceUser() {
  const { status, user } = await getCurrentUserSession();
  if (status === "unavailable") return null;
  if (!user) redirect(await loginHrefForRequest("/entreprenor"));
  if (!isContractorAccount(user.roleSlugs)) redirect(defaultDashboardForRoles(user.roleSlugs));
  if (!user.organizationId || !user.supplierId) redirect("/?kontofel=entreprenor-saknar-leverantor");
  return user;
}
