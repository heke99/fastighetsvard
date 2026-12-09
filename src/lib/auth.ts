import { headers } from "next/headers";
import { cache } from "react";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { hasOperationalPermission, hasPermission, type Resource, type Action, type PropertyPermissionScope } from "./permissions";
import { createServerSupabaseClient } from "./supabase/server";
import { getTrustedClientIp } from "./http-client-ip";
import {
  readCurrentUserContext,
  recordCurrentLogin,
} from "./repositories/auth-context";
import { isStaffAccount } from "./role-routing";
import { reconcileVerifiedAuthUser } from "./repositories/auth-reconciliation";
import { authorizationUnavailable } from "./auth-status";
import { authRequestPathHeader, authReturnHref, authReturnPath } from "./auth-return";

export class AuthError extends Error {
  constructor(message: string, public code: string) {
    super(message);
    this.name = "AuthError";
  }
}

export async function login(email: string, password: string, ip?: string) {
  const supabase = await createServerSupabaseClient();
  const normalizedEmail = email.toLowerCase().trim();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: normalizedEmail,
    password,
  });

  if (error || !data.user) {
    const message = error?.message?.toLowerCase() ?? "";
    if (message.includes("email not confirmed")) {
      throw new AuthError(
        "Bekräfta din e-postadress innan du loggar in.",
        "email_not_confirmed"
      );
    }
    throw new AuthError("Fel e-post eller lösenord.", "invalid_credentials");
  }

  let profile;
  try {
    profile = await readCurrentUserContext(supabase);
    if (!profile && (await reconcileVerifiedAuthUser(data.user.id))) {
      profile = await readCurrentUserContext(supabase);
    }
  } catch (profileError) {
    console.error("FaddeBo login profile lookup failed", profileError);
    await supabase.auth.signOut();
    throw new AuthError(
      "Kontot kunde inte kopplas till FaddeBo. Kontrollera Supabase-projektet och databasens migrationer.",
      "profile_lookup_failed"
    );
  }

  if (!profile) {
    await supabase.auth.signOut();
    throw new AuthError(
      "Kontot saknar en aktiv FaddeBo-profil. Bekräfta e-posten eller kontakta administratören.",
      "inactive"
    );
  }

  // Senast-inloggad och revisionsspår får aldrig göra en i övrigt giltig
  // inloggning obrukbar. Logga felet och låt sessionen fortsätta.
  try {
    await recordCurrentLogin(supabase, ip);
  } catch (auditError) {
    console.error("FaddeBo login audit update failed", auditError);
  }

  return { user: profile, session: data.session };
}

/** Supabase SSR skriver auth-cookies direkt vid signIn/signUp. */
export async function setSessionCookie(_token?: string) {}

export async function loginHrefForRequest(fallbackPath?: string) {
  const requestPath = (await headers()).get(authRequestPathHeader);
  return authReturnHref("/logga-in", authReturnPath(requestPath) ?? fallbackPath);
}

export async function clearSessionCookie() {
  const supabase = await createServerSupabaseClient();
  await supabase.auth.signOut();
}

export interface CurrentUser {
  id: string;
  email: string;
  organizationId: string | null;
  personId: string | null;
  supplierId: string | null;
  permissions: string[];
  propertyPermissions?: PropertyPermissionScope[];
  roleSlugs: string[];
  roleNames: string[];
  person: {
    id: string;
    firstName: string;
    lastName: string;
    roles: string[];
  } | null;
}

type CurrentUserSession =
  | { status: "authenticated"; user: CurrentUser }
  | { status: "unauthenticated" | "unavailable"; user: null };

/** Verifierar identitet och appbehörigheter inom den aktuella förfrågan. */
export const getCurrentUserSession = cache(async (): Promise<CurrentUserSession> => {
  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.auth.getUser();
    if (error) {
      if (isAuthRetryableFetchError(error) || error.name === "AuthUnknownError" || error.status === 429 || (error.status ?? 0) >= 500) {
        console.error("FaddeBo user verification service unavailable", error.status ?? "unknown_status");
        return { status: "unavailable", user: null };
      }
      return { status: "unauthenticated", user: null };
    }
    if (!data.user) return { status: "unauthenticated", user: null };

    const user = await readCurrentUserContext(supabase);
    return user ? { status: "authenticated", user } : { status: "unauthenticated", user: null };
  } catch (error) {
    console.error("FaddeBo current user context failed", error);
    return { status: "unavailable", user: null };
  }
});

type CurrentUserOptions = { onUnavailable?: "throw" };

export async function getCurrentUser(options?: CurrentUserOptions): Promise<CurrentUser | null> {
  const { status, user } = await getCurrentUserSession();
  if (status === "unavailable" && options?.onUnavailable === "throw") {
    // Next can reuse an existing layout on client navigation. Its error boundary
    // receives this code even when Next redacts the server error message.
    throw Object.assign(new AuthError("Behörigheten kunde inte verifieras.", authorizationUnavailable), {
      digest: authorizationUnavailable,
    });
  }
  return user;
}

export async function logout() {
  const supabase = await createServerSupabaseClient();
  await supabase.auth.signOut();
}

export async function requireUser(options?: CurrentUserOptions): Promise<CurrentUser> {
  const user = await getCurrentUser(options);
  if (!user) throw new AuthError("Inloggning krävs.", "unauthenticated");
  return user;
}

export async function requirePermission(resource: Resource, action: Action, options?: CurrentUserOptions): Promise<CurrentUser> {
  const user = await requireUser(options);
  if (!hasPermission(user.permissions, resource, action)) {
    throw new AuthError("Behörighet saknas.", "forbidden");
  }
  return user;
}

export async function requireOperationalPermission(resource: Resource, action: Action): Promise<CurrentUser> {
  const user = await requireUser();
  if (!user.organizationId || !hasOperationalPermission(user, resource, action)) {
    throw new AuthError("Behörighet saknas.", "forbidden");
  }
  return user;
}

export async function requireStaff(): Promise<CurrentUser> {
  const user = await requireUser();
  if (!isStaffAccount(user.roleSlugs)) {
    throw new AuthError("Behörighet saknas.", "forbidden");
  }
  return user;
}

export async function getClientIp(): Promise<string | undefined> {
  const requestHeaders = await headers();
  return getTrustedClientIp(requestHeaders);
}
