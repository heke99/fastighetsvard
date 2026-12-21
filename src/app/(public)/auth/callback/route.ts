import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { failedEmailHref, authReturnPath, signupReturnPath } from "@/lib/auth-return";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const otpTypes = new Set<EmailOtpType>([
  "signup",
  "invite",
  "recovery",
  "magiclink",
  "email_change",
  "email",
]);

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const next = authReturnPath(url.searchParams.get("next"));
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const rawType = url.searchParams.get("type") as EmailOtpType | null;
  const supabase = await createServerSupabaseClient();

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next ?? "/mina-sidor", url.origin));
    console.error("FaddeBo Supabase PKCE callback failed", error.message);
  }

  if (tokenHash && rawType && otpTypes.has(rawType)) {
    const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: rawType });
    if (!error) {
      if (rawType === "email_change" && !data.session) {
        return NextResponse.redirect(new URL("/auth/adressbyte", url.origin));
      }
      const destination = rawType === "signup" ? signupReturnPath(next, data.user?.user_metadata.signup_next) : next;
      return NextResponse.redirect(new URL(destination ?? "/mina-sidor", url.origin));
    }
    console.error("FaddeBo Supabase token callback failed", error.message);
  }

  return NextResponse.redirect(new URL(failedEmailHref(rawType, next, "/logga-in?authfel=1"), url.origin));
}
