"use server";

import { cookies } from "next/headers";

import { redirect } from "next/navigation";
import { z } from "zod";
import { login, getClientIp, AuthError } from "@/lib/auth";
import { registerAccount, activateInvitation } from "@/lib/services/accounts";
import { audit } from "@/lib/audit";
import { getAppUrl } from "@/lib/app-url";
import { authReturnHref, authReturnPath } from "@/lib/auth-return";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  findUserByAuthId,
  findUserForPasswordReset,
} from "@/lib/repositories/account-lookups";
import { defaultDashboardForRoles } from "@/lib/role-routing";

export interface AuthFormState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string>;
}

export async function loginAction(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { status: "error", message: "Ange e-post och lösenord." };
  let dashboard = "/mina-sidor";
  try {
    const result = await login(email, password, await getClientIp());
    dashboard = defaultDashboardForRoles(result.user.roleSlugs);
  } catch (error) {
    if (error instanceof AuthError) return { status: "error", message: error.message };
    return { status: "error", message: "Inloggningen misslyckades." };
  }
  redirect(authReturnPath(formData.get("next")) ?? dashboard);
}

const registerSchema = z.object({
  firstName: z.string().min(1, "Ange förnamn.").max(100),
  lastName: z.string().min(1, "Ange efternamn.").max(100),
  email: z.string().email("Ogiltig e-postadress."),
  phone: z.string().max(30).optional(),
  password: z.string().min(10, "Lösenordet måste vara minst 10 tecken."),
  passwordConfirm: z.string(),
  consent: z.literal("1", { error: "Du måste godkänna behandling av personuppgifter." }),
});

export async function registerAction(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const next = authReturnPath(formData.get("next"));
  const parsed = registerSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[issue.path.join(".")] = issue.message;
    return { status: "error", message: "Kontrollera fälten nedan.", fieldErrors };
  }
  if (parsed.data.password !== parsed.data.passwordConfirm) {
    return { status: "error", message: "Kontrollera fälten nedan.", fieldErrors: { passwordConfirm: "Lösenorden stämmer inte överens." } };
  }
  try {
    await registerAccount({
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
      email: parsed.data.email,
      phone: parsed.data.phone,
      password: parsed.data.password,
      next,
    });
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Registreringen misslyckades." };
  }
  redirect(authReturnHref("/logga-in?verifiering=skickad", next));
}

export async function activateAction(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const token = String(formData.get("token") ?? "");
  const password = String(formData.get("password") ?? "");
  const passwordConfirm = String(formData.get("passwordConfirm") ?? "");
  if (password.length < 10) return { status: "error", fieldErrors: { password: "Lösenordet måste vara minst 10 tecken." }, message: "Kontrollera fälten." };
  if (password !== passwordConfirm) return { status: "error", fieldErrors: { passwordConfirm: "Lösenorden stämmer inte överens." }, message: "Kontrollera fälten." };
  let signedIn: boolean;
  try {
    const { session } = await activateInvitation(token, password, await getClientIp());
    signedIn = Boolean(session);
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Aktiveringen misslyckades." };
  }
  redirect(signedIn ? "/mina-sidor" : "/logga-in?aktiverat=1");
}

export async function requestPasswordResetAction(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const email = String(formData.get("email") ?? "").toLowerCase().trim();
  if (!z.string().email().safeParse(email).success) return { status: "error", message: "Ange en giltig e-postadress.", fieldErrors: { email: "Kontrollera e-postadressen." } };
  // Navigation context is not an authentication credential. Save only a safe
  // local path, independent of whether the submitted account exists.
  const returnPath = authReturnPath(formData.get("next"));
  const cookieStore = await cookies();
  if (returnPath) cookieStore.set("faddebo-recovery-next", returnPath, { httpOnly: true, sameSite: "lax", secure: getAppUrl().startsWith("https:"), path: "/", maxAge: 1800 });
  else cookieStore.delete("faddebo-recovery-next");

  const profile = await findUserForPasswordReset(email);
  if (profile) {
    try {
      const supabase = await createServerSupabaseClient();
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${getAppUrl()}/aterstall-losenord`,
      });
      if (error) throw new Error(error.message);

      await audit({
        organizationId: profile.organizationId,
        userId: profile.id,
        action: "password_reset_requested",
        entityType: "user",
        entityId: profile.id,
      });
    } catch (error) {
      // Behåll ett icke-uppräknande publikt svar, men logga SMTP/Auth-felet.
      console.error("FaddeBo password reset dispatch failed", error);
    }
  }

  return {
    status: "success",
    message: "Om e-postadressen finns hos oss har vi skickat en återställningslänk.",
  };
}

export async function resendConfirmationAction(
  _prev: AuthFormState,
  formData: FormData
): Promise<AuthFormState> {
  const email = String(formData.get("email") ?? "").toLowerCase().trim();
  if (!z.string().email().safeParse(email).success) {
    return { status: "error", message: "Ange en giltig e-postadress." };
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.auth.resend({
      type: "signup",
      email,
      options: {
        emailRedirectTo: `${getAppUrl()}${authReturnHref("/auth/callback", authReturnPath(formData.get("next")) ?? "/mina-sidor")}`,
      },
    });
    if (error) {
      console.error("FaddeBo confirmation resend failed", { status: error.status, code: error.code });
    }
  } catch {
    console.error("FaddeBo confirmation resend could not connect to Auth");
    return { status: "error", message: "Anropet kunde inte bekräftas. Kontrollera anslutningen och försök igen." };
  }

  return {
    status: "idle",
    message: "Begäran har behandlats. Av integritetsskäl kan vi inte bekräfta om ett mejl har skickats. Kontrollera inkorgen och försök igen senare vid behov.",
  };
}

export async function resetPasswordAction(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const password = String(formData.get("password") ?? "");
  const passwordConfirm = String(formData.get("passwordConfirm") ?? "");
  if (password.length < 10) return { status: "error", message: "Lösenordet måste vara minst 10 tecken." };
  if (password !== passwordConfirm) return { status: "error", message: "Lösenorden stämmer inte överens." };
  const supabase = await createServerSupabaseClient();
  const { data: current } = await supabase.auth.getUser();
  if (!current.user || current.user.id !== formData.get("authUserId")) return { status: "error", message: "Återställningssessionen saknas eller har ändrats. Öppna länken igen." };
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { status: "error", message: error.message };

  const profile = await findUserByAuthId(current.user.id);
  if (profile) {
    await audit({
      organizationId: profile.organizationId,
      userId: profile.id,
      action: "password_reset",
      entityType: "user",
      entityId: profile.id,
    });
  }
  const cookieStore = await cookies();
  const returnPath = authReturnPath(cookieStore.get("faddebo-recovery-next")?.value);
  cookieStore.delete("faddebo-recovery-account");
  cookieStore.delete("faddebo-recovery-next");
  redirect(authReturnHref("/logga-in?aterstallt=1", returnPath));
}
