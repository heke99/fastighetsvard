import { sha256 } from "@/lib/crypto";
import { utcTimestampForClient } from "@/lib/utc-timestamp";
import { getAppUrl } from "@/lib/app-url";
import { authReturnHref, authReturnPath } from "@/lib/auth-return";
import { claimInvitation, InvitationClaimRejected } from "@/lib/repositories/rental-operations";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  findExistingAccountIdentity,
  getDefaultOrganizationRecord,
  getInvitationClaimDetails,
} from "@/lib/repositories/account-lookups";

/** Plattformen körs för en organisation. Används av kontrollerade adminflöden. */
export async function getDefaultOrganization() {
  const org = await getDefaultOrganizationRecord();
  if (!org) throw new Error("Ingen organisation är konfigurerad. Kör Supabase-seedningen.");
  return org;
}

export interface RegisterInput {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  password: string;
  next?: string;
}

async function signIn(email: string, password: string) {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error("Kontot aktiverades men automatisk inloggning misslyckades.");
  return data.session;
}

/**
 * Vanlig självregistrering går alltid genom Supabase verifieringsmejl.
 * Appens User/Person skapas först av databastriggern när email_confirmed_at finns.
 * Därmed kan självregistrering aldrig claima en importerad person via e-postmatchning.
 */
export async function registerAccount(input: RegisterInput) {
  const email = input.email.toLowerCase().trim();
  const next = authReturnPath(input.next);
  const existing = await findExistingAccountIdentity(email);
  if (existing.hasUser || existing.hasPerson) {
    throw new Error(
      "E-postadressen är redan kopplad till ett konto eller en inbjudan. Välj Glömt lösenord eller kontakta info@faddebo.se."
    );
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password: input.password,
    options: {
      emailRedirectTo: `${getAppUrl()}${authReturnHref("/auth/callback", next ?? "/mina-sidor")}`,
      data: {
        first_name: input.firstName.trim(),
        last_name: input.lastName.trim(),
        phone: input.phone?.trim() || null,
        claim_mode: "self_signup",
        ...(next ? { signup_next: next } : {}),
      },
    },
  });

  if (error) throw new Error(error.message || "Kunde inte skapa konto.");
  if (!data.user) throw new Error("Kunde inte skapa konto.");
  return {
    authUserId: data.user.id,
    verificationPending: !data.session,
  };
}

/**
 * Aktivera en importerad person via en person-, organisations- och e-postbunden
 * engångsinbjudan. Den slutliga claimen sker atomiskt i PostgreSQL.
 */
export async function activateInvitation(token: string, password: string, _ip?: string) {
  const tokenHash = sha256(token);
  const invitation = await getInvitationClaimDetails(tokenHash);
  if (
    !invitation ||
    invitation.acceptedAt ||
    !utcTimestampForClient(invitation.expiresAt) ||
    Date.parse(utcTimestampForClient(invitation.expiresAt)!) <= Date.now()
  ) {
    throw new Error("Inbjudan är ogiltig eller har gått ut.");
  }

  const admin = createAdminClient();
  const { data: authData, error: authError } = await admin.auth.admin.createUser({
    email: invitation.email,
    password,
    // Detta är inte vanlig självregistrering. E-postinnehavet verifieras genom
    // den single-use token som skickades till den bundna adressen.
    email_confirm: true,
    user_metadata: {
      first_name: invitation.person.firstName,
      last_name: invitation.person.lastName,
      claim_mode: "invitation",
      invitation_id: invitation.id,
    },
  });
  if (authError || !authData.user) throw new Error(authError?.message ?? "Kunde inte aktivera kontot.");

  let claimed: Awaited<ReturnType<typeof claimInvitation>>;
  try {
    claimed = await claimInvitation({ tokenHash, authUserId: authData.user.id });
  } catch (error) {
    if (error instanceof InvitationClaimRejected) {
      await admin.auth.admin.deleteUser(authData.user.id).catch(() => undefined);
    }
    throw error;
  }

  // A committed invitation claim must survive an Auth service outage.
  const session = await signIn(invitation.email, password).catch(() => null);
  return { user: claimed, session };
}
