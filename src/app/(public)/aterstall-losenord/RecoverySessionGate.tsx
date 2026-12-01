"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { ResetPasswordForm } from "./ResetPasswordForm";
import { authReturnHref } from "@/lib/auth-return";
import { resolveRecoveryAccount } from "@/lib/recovery-account";

type GateState = "checking" | "ready" | "expired";

/**
 * Supabase's default hosted invite/recovery templates may return an implicit
 * session in the URL fragment. FaddeBo's custom templates use /auth/confirm
 * and SSR cookies, but this bridge keeps the flow functional before the hosted
 * templates have been pasted into Dashboard as well.
 */
export function RecoverySessionGate({ expectedAuthUserId, invalidLink, next }: { expectedAuthUserId: string | null; invalidLink: boolean; next?: string }) {
  const [state, setState] = useState<GateState>("checking");
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const supabase = createBrowserSupabaseClient();

    async function establishSession() {
      try {
        const account = await resolveRecoveryAccount(supabase.auth, hash, expectedAuthUserId, invalidLink);
        if (!cancelled) {
          if (!account) { setState("expired"); return; }
          if (hash.has("access_token")) window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
          setUserId(account); setState("ready");
        }
      } catch {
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
    return <p className="mt-6 text-sm text-stone-600">Vi kontrollerar din återställningslänk …</p>;
  }

  if (state === "expired") {
    return (
      <div className="card mt-6 space-y-4 p-6">
        <p className="text-sm text-stone-700">Länken är ogiltig eller har gått ut.</p>
        <Link href={authReturnHref("/glomt-losenord",next)} className="btn-primary inline-flex">
          Skicka en ny länk
        </Link>
      </div>
    );
  }

  return userId ? <ResetPasswordForm authUserId={userId} /> : null;
}
