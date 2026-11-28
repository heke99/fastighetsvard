import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/** Called only with user IDs from an already authorized, organization-scoped parent read. */
export async function readWorkspaceUserLabels(organizationId: string, userIds: string[], allowEmailFallback = false): Promise<Map<string, { id: string; name: string }>> {
  if (!userIds.length) return new Map();
  const admin = createAdminClient();
  const users = await admin.from("User").select(allowEmailFallback ? "id,personId,email" : "id,personId").eq("organizationId", organizationId).in("id", [...new Set(userIds)]);
  if (users.error) throw new Error("Användarnas namn kunde inte läsas.");
  const userRows = (users.data ?? []) as unknown as { id: string; personId: string | null; email?: string }[];
  const personIds = [...new Set(userRows.map(user => user.personId).filter((id): id is string => Boolean(id)))];
  const people = personIds.length
    ? await admin.from("Person").select("id,firstName,lastName,protectedIdentity").eq("organizationId", organizationId).in("id", personIds)
    : { data: [], error: null };
  if (people.error) throw new Error("Användarnas personkoppling kunde inte läsas.");
  const personMap = new Map((people.data ?? []).map(person => [person.id, person] as const));
  return new Map(userRows.map(user => {
    const person = user.personId ? personMap.get(user.personId) : undefined;
    const protectedPerson = user.personId && (!person || person.protectedIdentity);
    const name = protectedPerson ? "Skyddad användare" : `${person?.firstName ?? ""} ${person?.lastName ?? ""}`.trim() || (allowEmailFallback && user.email ? user.email : "Användare utan namn");
    return [user.id, { id: user.id, name }] as const;
  }));
}
