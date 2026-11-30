"use client";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";
import { withAuthFeedback } from "@/lib/auth-form-feedback";

import { useActionState, useState } from "react";
import {
  resendConfirmationAction,
  type AuthFormState,
} from "@/app/(public)/auth-actions";

const initialState: AuthFormState = { status: "idle" };

export function ResendConfirmationForm({ next, initiallyOpen = false }: { next?: string; initiallyOpen?: boolean }) {
  const [state, formAction, pending] = useActionState(withAuthFeedback(resendConfirmationAction), initialState);

  const [email,setEmail] = useState("");
  return (
    <details open={initiallyOpen || undefined} className="mt-4 rounded-lg border border-brand-200 bg-white p-3">
      <summary className="cursor-pointer text-sm font-semibold text-brand-800">
        Skicka bekräftelsemejlet igen
      </summary>
      <form ref={preserveControlledForm} aria-busy={pending} action={formAction} className="mt-3 space-y-3" noValidate>
        {next && <input type="hidden" name="next" value={next} />}
        {state.message && (
          <div
            role={state.status === "error" ? "alert" : "status"}
            className={`rounded-md p-2 text-sm ${
              state.status === "error" ? "bg-red-50 text-red-800" : "bg-brand-50 text-brand-800"
            }`}
          >
            {state.message}
          </div>
        )}
        <>
            <div>
              <label htmlFor="resend-email" className="label">E-postadress</label>
              <input
                id="resend-email"
                name="email"
                type="email"
                autoComplete="email"
                value={email} onChange={event=>setEmail(event.target.value)} disabled={pending}
                required
                className="input"
              />
            </div>
            <button type="submit" disabled={pending} className="btn-secondary w-full">
              {pending ? "Skickar …" : "Skicka nytt bekräftelsemejl"}
            </button>
          </>
      </form>
    </details>
  );
}
