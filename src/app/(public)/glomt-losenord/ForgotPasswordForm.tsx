"use client";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";
import { withAuthFeedback } from "@/lib/auth-form-feedback";

import { useActionState } from "react";
import { requestPasswordResetAction, type AuthFormState } from "@/app/(public)/auth-actions";

const initialState: AuthFormState = { status: "idle" };

export function ForgotPasswordForm({ next }: { next?: string }) {
  const [state, formAction, pending] = useActionState(withAuthFeedback(requestPasswordResetAction), initialState);

  return (
    <form ref={preserveControlledForm} aria-busy={pending} action={formAction} className="card mt-6 space-y-4 p-6" noValidate>
      {next && <input type="hidden" name="next" value={next} />}
      {state.status === "error" && (
        <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-800">
          {state.message}
        </div>
      )}
      {state.status === "success" ? (
        <div role="status" className="rounded-lg bg-brand-50 p-3 text-sm font-medium text-brand-800">
          {state.message}
        </div>
      ) : (
        <>
          <div>
            <label htmlFor="email" className="label">E-postadress</label>
            <input id="email" name="email" type="email" autoComplete="email" required aria-invalid={Boolean(state.fieldErrors?.email)} aria-describedby={state.fieldErrors?.email ? "recovery-email-error" : undefined} className="input" />
            {state.fieldErrors?.email && <p id="recovery-email-error" className="form-error">{state.fieldErrors.email}</p>}
          </div>
          <button type="submit" disabled={pending} className="btn-primary w-full">
            {pending ? "Skickar …" : "Skicka återställningslänk"}
          </button>
        </>
      )}
    </form>
  );
}
