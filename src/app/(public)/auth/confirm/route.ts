import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { authReturnHref, authReturnPath, signupReturnPath } from "@/lib/auth-return";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const allowedTypes = new Set<EmailOtpType>([
  "signup",
  "invite",
  "recovery",
  "magiclink",
  "email_change",
  "email",
]);

/**
 * Server-side verifiering för Supabase Auth-mejl. De FaddeBo-formgivna
 * mallarna länkar hit med TokenHash, så sessionen kan lagras i SSR-cookies
 * innan användaren skickas vidare.
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get("token_hash");
  const rawType = url.searchParams.get("type") as EmailOtpType | null;
  const next = authReturnPath(url.searchParams.get("next"));

  if (!tokenHash || !rawType || !allowedTypes.has(rawType)) {
    return NextResponse.redirect(new URL(authReturnHref("/logga-in?authfel=ogiltig_lank", next), url.origin));
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.verifyOtp({
    token_hash: tokenHash,
    type: rawType,
  });

  if (error) {
    console.error("FaddeBo Supabase email verification failed", {
      type: rawType,
      message: error.message,
    });
    return NextResponse.redirect(new URL(authReturnHref("/logga-in?authfel=utgangen_lank", next), url.origin));
  }

  const fallback = rawType === "invite" || rawType === "recovery" ? "/aterstall-losenord" : "/mina-sidor";
  const destination = rawType === "signup"
    ? signupReturnPath(next, data.user?.user_metadata.signup_next)
    : next ?? fallback;
  return NextResponse.redirect(new URL(destination, url.origin));
}
