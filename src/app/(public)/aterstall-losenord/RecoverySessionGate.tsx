"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { ResetPasswordForm } from "./ResetPasswordForm";

type GateState = "checking" | "ready" | "expired";

/**
 * Supabase's default hosted invite/recovery templates may return an implicit
 * session in the URL fragment. FaddeBo's custom templates use /auth/confirm
 * and SSR cookies, but this bridge keeps the flow functional before the hosted
 * templates have been pasted into Dashboard as well.
 */
export function RecoverySessionGate({ expectedAuthUserId, invalidLink }: { expectedAuthUserId: string | null; invalidLink: boolean }) {
  const [state, setState] = useState<GateState>("checking");
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const supabase = createBrowserSupabaseClient();

    async function establishSession() {
      try {
        const accessToken = hash.get("access_token");
        const refreshToken = hash.get("refresh_token");

        let linkedAccount = expectedAuthUserId;
        if (invalidLink || hash.has("error") || hash.has("error_code") || Boolean(accessToken) !== Boolean(refreshToken)) throw new Error("Ogiltig återställningslänk.");
        if (accessToken && refreshToken) {
          if (!["recovery", "invite"].includes(hash.get("type") ?? "")) throw new Error("Ogiltig återställningslänk.");
          // Verify the link's token itself, not a pre-existing browser session.
          const linked = await supabase.auth.getUser(accessToken);
          if (linked.error || !linked.data.user) throw new Error("Ogiltig återställningslänk.");
          linkedAccount = linked.data.user.id;
          const established = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
          if (established.error || established.data.user?.id !== linkedAccount) throw new Error("Kontot i länken kunde inte verifieras.");
        }

        const { data, error } = await supabase.auth.getUser();
        if (error || !data.user || !linkedAccount || data.user.id !== linkedAccount) {
          if (!cancelled) setState("expired");
          return;
        }
        if (!cancelled) {
          if (accessToken) window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
          setUserId(data.user.id); setState("ready");
        }
      } catch (error) {
        console.error("FaddeBo recovery session bridge failed");
        if (!cancelled) setState("expired");
      }
    }

    void establishSession();
    return () => {
      cancelled = true;
    };
  }, [expectedAuthUserId, invalidLink]);

  if (state === "checking") {
    return <p className="mt-6 text-sm text-stone-600">Verifierar den säkra länken …</p>;
  }

  if (state === "expired") {
    return (
      <div className="card mt-6 space-y-4 p-6">
        <p className="text-sm text-stone-700">Länken är ogiltig eller har gått ut.</p>
        <Link href="/glomt-losenord" className="btn-primary inline-flex">
          Skicka en ny länk
        </Link>
      </div>
    );
  }

  return userId ? <ResetPasswordForm authUserId={userId} /> : null;
}
