import "server-only";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";

export async function listApiKeyWorkspace({ page = 1, pageSize = 50, search = "", status = "all", id }: { page?: number; pageSize?: number; search?: string; status?: string; id?: string }) {
  const user = await getCurrentUser();
  if (!user?.organizationId || !hasPermission(user.permissions, "apikeys", "read")) throw new Error("Behörighet saknas.");
  let query = createAdminClient().from("ApiKey").select("id,name,keyPrefix,scopes,allowedIps,isActive,lastUsedAt,revokedAt,expiresAt,createdAt", { count: "exact" }).eq("organizationId", user.organizationId);
  if (id) query = query.eq("id", id);
  if (search) query = query.ilike("name", `%${search.slice(0, 120).replace(/[\\%_]/g, "\\$&")}%`);
  const now = new Date().toISOString();
  if (status === "active") query = query.eq("isActive", true).is("revokedAt", null).or(`expiresAt.is.null,expiresAt.gt.${now}`);
  if (status === "revoked") query = query.or("revokedAt.not.is.null,isActive.eq.false");
  if (status === "expired") query = query.eq("isActive", true).is("revokedAt", null).lte("expiresAt", now);
  const size = [10, 25, 50, 100].includes(pageSize) ? pageSize : 50;
  const safePage = Number.isSafeInteger(page) && page > 0 && page * size <= 2_147_483_647 ? page : 1;
  const ordered = query.order("createdAt", { ascending: false }).order("id");
  const { data, error, count } = await ordered.range((safePage - 1) * size, safePage * size - 1);
  if (error && error.code !== "PGRST103") throw new Error("API-nycklarna kunde inte läsas.");
  let total = count ?? 0;
  if (error?.code === "PGRST103") {
    const recount = await ordered.range(0, 0);
    if (recount.error && recount.error.code !== "PGRST103") throw new Error("API-nycklarna kunde inte räknas.");
    total = recount.count ?? 0;
  }
  return { items: data ?? [], total };
}
