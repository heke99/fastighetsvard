import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { failedEmailHref, authReturnHref, authReturnPath, signupReturnPath } from "@/lib/auth-return";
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
  const code = url.searchParams.get("code");
  const rawType = url.searchParams.get("type") as EmailOtpType | null;
  const next = authReturnPath(url.searchParams.get("next"));

  if ((!tokenHash && !code) || (tokenHash && code) || !rawType || !allowedTypes.has(rawType) || (code && rawType !== "recovery")) {
    return NextResponse.redirect(new URL(authReturnHref("/logga-in?authfel=ogiltig_lank", next), url.origin));
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = code
    ? await supabase.auth.exchangeCodeForSession(code)
    : await supabase.auth.verifyOtp({ token_hash: tokenHash!, type: rawType });

  // Secure email changes require both inboxes. The first valid confirmation
  // returns no session; it is pending, not an expired or invalid link.
  if (!error && rawType === "email_change" && !data.session) {
    return NextResponse.redirect(new URL("/auth/adressbyte", url.origin));
  }

  if (error || !data.user) {
    console.error("FaddeBo Supabase email verification failed", {
      type: rawType,
      message: error?.code ?? "missing_verified_user",
    });
    return NextResponse.redirect(new URL(failedEmailHref(rawType, next, "/logga-in?authfel=utgangen_lank"), url.origin));
  }

  const fallback = rawType === "invite" || rawType === "recovery" ? "/aterstall-losenord" : "/mina-sidor";
  const destination = rawType === "signup"
    ? signupReturnPath(next, data.user?.user_metadata.signup_next)
    : next ?? fallback;
  const target = new URL(destination, url.origin);
  if (rawType === "signup" && data.session) {
    // Keep the browser's host because the new session cookies are scoped to it.
    // URL normalization may turn a leading dot segment into a `//` path.
    const location = target.pathname.startsWith("//") ? "/mina-sidor" : target.href.slice(target.origin.length);
    return new NextResponse(null, { status: 307, headers: { Location: location } });
  }

  const response = NextResponse.redirect(target);
  if ((rawType === "recovery" || rawType === "invite") &&
      new URL(destination, url.origin).pathname === "/aterstall-losenord") {
    // An account hint only: password mutation still requires a verified Auth session.
    response.cookies.set("faddebo-recovery-account", data.user.id, {
      httpOnly: true, sameSite: "lax", secure: url.protocol === "https:",
      path: "/", maxAge: 900,
    });
  }
  return response;
}
