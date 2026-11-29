"use client";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";
import { withAuthFeedback } from "@/lib/auth-form-feedback";
import { PasswordFields } from "@/components/PasswordFields";
import { useActionState } from "react";
import { resetPasswordAction, type AuthFormState } from "@/app/(public)/auth-actions";
const initialState: AuthFormState = { status: "idle" };
export function ResetPasswordForm({ authUserId }: { authUserId: string }) {
  const [state, formAction, pending] = useActionState(withAuthFeedback(resetPasswordAction), initialState);
  return (
    <form ref={preserveControlledForm} aria-busy={pending} action={formAction} className="card mt-6 space-y-4 p-6" noValidate>
      <input type="hidden" name="authUserId" value={authUserId} />
      {state.status === "error" && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-800">{state.message}</div>}
      <PasswordFields errors={state.fieldErrors} disabled={pending} />
      <button type="submit" disabled={pending} className="btn-primary w-full">{pending ? "Sparar …" : "Spara nytt lösenord"}</button>
    </form>
  );
}
