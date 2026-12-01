import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { utcTimestampForClient } from "@/lib/utc-timestamp";

function failure(operation: string, code?: string): never {
  throw new Error(`${operation} misslyckades${code ? ` (${code})` : ""}.`);
}

export async function getInvitationPreview(tokenHash: string) {
  const admin = createAdminClient();
  const { data: invitation, error } = await admin
    .from("Invitation")
    .select("personId,organizationId,email,acceptedAt,expiresAt")
    .eq("tokenHash", tokenHash)
    .is("revokedAt", null)
    .maybeSingle();
  if (error) failure("Inbjudningskontroll", error.code);
  const expiresAt = utcTimestampForClient(invitation?.expiresAt);
  if (invitation?.acceptedAt) return { acceptedAt: String(invitation.acceptedAt) };
  if (!invitation || !expiresAt || Date.parse(expiresAt) <= Date.now()) return null;

  const { data: person, error: personError } = await admin
    .from("Person")
    .select("firstName,email")
    .eq("id", invitation.personId)
    .eq("organizationId", invitation.organizationId)
    .maybeSingle();
  if (personError) failure("Inbjudningsperson", personError.code);
  if (!person || typeof person.email !== "string" || typeof invitation.email !== "string" ||
      person.email.trim().toLowerCase() !== invitation.email.trim().toLowerCase()) return null;

  return {
    acceptedAt: null,
    expiresAt,
    firstName: String(person.firstName),
  };
}


export async function findExistingAccountIdentity(email: string) {
  const admin = createAdminClient();
  const normalized = email.toLowerCase().trim();
  // ILIKE retains case-insensitive matching, but the input must be a literal.
  const literal = normalized.replace(/[\\%_]/g, "\\$&");
  const [{ data: user, error: userError }, { data: person, error: personError }] = await Promise.all([
    admin.from("User").select("id").ilike("email", literal).limit(1).maybeSingle(),
    admin.from("Person").select("id").ilike("email", literal).limit(1).maybeSingle(),
  ]);
  if (userError) failure("Kontokontroll", userError.code);
  if (personError) failure("Personkontroll", personError.code);
  return { hasUser: Boolean(user), hasPerson: Boolean(person) };
}

export async function findUserForPasswordReset(email: string) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("User")
    .select("id,organizationId")
    .eq("email", email)
    .eq("isActive", true)
    .maybeSingle();
  if (error) failure("Kontouppslag", error.code);
  return data
    ? {
        id: String(data.id),
        organizationId: data.organizationId ? String(data.organizationId) : null,
      }
    : null;
}

export async function findUserByAuthId(authUserId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("User")
    .select("id,organizationId")
    .eq("authUserId", authUserId)
    .maybeSingle();
  if (error) failure("Auth-kontouppslag", error.code);
  return data
    ? {
        id: String(data.id),
        organizationId: data.organizationId ? String(data.organizationId) : null,
      }
    : null;
}

export async function getInvitationClaimDetails(tokenHash: string) {
  const admin = createAdminClient();
  const { data: invitation, error } = await admin
    .from("Invitation")
    .select("id,personId,organizationId,email,acceptedAt,expiresAt")
    .eq("tokenHash", tokenHash)
    .is("revokedAt", null)
    .maybeSingle();
  if (error) failure("Inbjudningsclaim", error.code);
  const expiresAt = utcTimestampForClient(invitation?.expiresAt);
  if (invitation?.acceptedAt) return { acceptedAt: String(invitation.acceptedAt) };
  if (!invitation || !expiresAt || Date.parse(expiresAt) <= Date.now()) return null;
  const { data: person, error: personError } = await admin
    .from("Person")
    .select("firstName,lastName,email")
    .eq("id", invitation.personId)
    .eq("organizationId", invitation.organizationId)
    .maybeSingle();
  if (personError) failure("Inbjudningsperson", personError.code);
  if (!person || typeof person.email !== "string" || typeof invitation.email !== "string" ||
      person.email.trim().toLowerCase() !== invitation.email.trim().toLowerCase()) return null;
  return {
    id: String(invitation.id),
    personId: String(invitation.personId),
    organizationId: String(invitation.organizationId),
    email: String(invitation.email),
    acceptedAt: null,
    expiresAt,
    person: {
      firstName: String(person.firstName),
      lastName: String(person.lastName),
    },
  };
}

export async function getDefaultOrganizationRecord() {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("Organization")
    .select("id,name,legalName,orgNumber,email,phone,createdAt")
    .order("createdAt", { ascending: true })
    .order("id", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) failure("Standardorganisation", error.code);
  return data;
}
