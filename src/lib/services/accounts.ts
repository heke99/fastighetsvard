import { createClient } from "@supabase/supabase-js";
import { getSupabasePublishableKey, getSupabaseUrl } from "@/lib/supabase/env";
import { sha256 } from "@/lib/crypto";
import { utcTimestampForClient } from "@/lib/utc-timestamp";
import { getAppUrl } from "@/lib/app-url";
import { authReturnHref, authReturnPath } from "@/lib/auth-return";
import { claimInvitation } from "@/lib/repositories/rental-operations";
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
  if (invitation?.acceptedAt) return { user: null, session: null };
  const expiresAt = utcTimestampForClient(invitation?.expiresAt);
  if (!invitation?.person || !expiresAt || Date.parse(expiresAt) <= Date.now()) {
    throw new Error("Inbjudan är ogiltig eller har gått ut.");
  }

  const admin = createAdminClient();
  const reservation = await admin.rpc("reserve_invitation_auth_creation", { p_token_hash: tokenHash });
  if (reservation.error || reservation.data !== true) {
    const latest = await getInvitationClaimDetails(tokenHash);
    if (latest?.acceptedAt) return { user: null, session: null };
    throw new Error("Aktiveringen kunde inte påbörjas. Kontrollera inbjudan och försök igen.");
  }
  let authUserId: string;
  // The invitation is the email-possession proof. App metadata can only be
  // assigned by Auth administration and binds the resulting identity.
  const created = await admin.auth.admin.createUser({
    email: invitation.email,
    password,
    email_confirm: true,
    app_metadata: {
      faddebo_invitation_id: invitation.id,
      faddebo_invitation_person_id: invitation.personId,
      faddebo_invitation_org_id: invitation.organizationId,
    },
    user_metadata: {
      first_name: invitation.person.firstName,
      last_name: invitation.person.lastName,
      claim_mode: "invitation",
      invitation_id: invitation.id,
    },
  }).catch(() => null);

  if (created?.data?.user?.id && !created.error) {
    authUserId = created.data.user.id;
  } else {
    const latest = await getInvitationClaimDetails(tokenHash);
    if (latest?.acceptedAt) return { user: null, session: null };

    const pending = await admin.rpc("pending_invitation_auth_user", { p_token_hash: tokenHash });
    if (pending.error || typeof pending.data !== "string") {
      throw new Error("Aktiveringen kunde inte bekräftas. Försök igen eller kontakta oss.");
    }
    // This client does not write browser cookies. Confirm the pending
    // identity's password before allowing the atomic database claim.
    const verifier = createClient(getSupabaseUrl(), getSupabasePublishableKey(), {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const verified = await verifier.auth.signInWithPassword({ email: invitation.email, password }).catch(() => null);
    if (verified?.error || verified?.data?.user?.id !== pending.data) {
      throw new Error("Ange samma lösenord som du valde när du först öppnade inbjudan.");
    }
    authUserId = pending.data;
  }

  let claimed: Awaited<ReturnType<typeof claimInvitation>>;
  try {
    claimed = await claimInvitation({ tokenHash, authUserId, requireBoundAuth: true });
  } catch (error) {
    const latest = await getInvitationClaimDetails(tokenHash).catch(() => null);
    if (latest?.acceptedAt) return { user: null, session: null };
    throw error;
  }

  const session = await signIn(invitation.email, password).catch(() => null);
  return { user: claimed, session };
}
