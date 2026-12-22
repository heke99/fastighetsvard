"use client";

import { useActionState, useState } from "react";
import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";
import { CopyValue } from "@/components/ui/CopyValue";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";
import { acceptCoApplicantInvite, createCoApplicantInvite, type CoApplicantState } from "./coapplicant-actions";

const initial: CoApplicantState = { status: "idle" };

export function CreateCoApplicantInviteForm({ applicationId }: { applicationId: string }) {
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [receipt, action, pending] = useActionState(async (previous: CoApplicantState, form: FormData): Promise<CoApplicantState> => {
    setSubmitted(String(form.get("email") ?? ""));
    try { return await createCoApplicantInvite(previous, form); }
    catch { return { status: "error", message: "Inbjudan kunde inte bekräftas. E-postadressen finns kvar så att du kan försöka igen." }; }
  }, initial);
  const state: CoApplicantState = !pending && submitted === email ? receipt : { status: "idle" };
  return (
    <form ref={preserveControlledForm} action={action} className="card space-y-3 p-5" aria-busy={pending}>
      <UnsavedChangesGuard dirty={Boolean(email) && state.status !== "success"} busy={pending} />
      <SessionRecoveryNotice message={state.message} />
      <input type="hidden" name="applicationId" value={applicationId} />
      <h2 className="font-semibold">Bjud in en medsökande</h2>
      <label className="block text-sm">
        Medsökandens e-postadress
        <input className="input mt-1" type="email" name="email" value={email} onChange={event => { setSubmitted(null); setEmail(event.target.value); }} disabled={pending} aria-invalid={state.status === "error"} aria-describedby={state.message ? "coapplicant-create-feedback" : undefined} autoComplete="email" maxLength={254} required />
      </label>
      {state.message && <p id="coapplicant-create-feedback" role={state.status === "error" ? "alert" : "status"} className={state.status === "error" ? "form-error" : "text-sm text-brand-800"}>{state.message}</p>}
      {!pending && receipt.code && !state.code && <p role="status">Skapa en ny inbjudningskod för den ändrade adressen.</p>}
      {state.code && <CopyValue value={state.code} label="Inbjudningskod" />}
      {state.code && (
        <label className="block text-sm">
          Dela koden med medsökanden. Koden gäller i sju dagar och kan användas under Mina ansökningar.
          <input className="input mt-1 font-mono" value={state.code} readOnly onFocus={(event) => event.target.select()} />
        </label>
      )}
      <button className="btn-secondary" disabled={pending} type="submit">{pending ? "Skapar inbjudan …" : "Skapa inbjudningskod"}</button>
    </form>
  );
}

export function AcceptCoApplicantInviteForm() {
  const [token, setToken] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [state, action, pending] = useActionState(async (previous: CoApplicantState, form: FormData): Promise<CoApplicantState> => {
    try { return await acceptCoApplicantInvite(previous, form); }
    catch { return { status: "error", message: "Svaret kunde inte bekräftas. Koden och din bekräftelse finns kvar så att du kan försöka igen." }; }
  }, initial);
  return (
    <details className="card p-5">
      <summary className="min-h-11 cursor-pointer py-2 font-semibold">Använd en inbjudningskod</summary>
      {state.status === "success" ? <p role="status" className="mt-3 rounded-lg bg-brand-50 p-3 text-sm text-brand-800">{state.message}</p> : <form ref={preserveControlledForm} action={action} className="mt-3 space-y-3" aria-busy={pending}>
        <UnsavedChangesGuard dirty={Boolean(token) || confirmed} busy={pending} />
        <SessionRecoveryNotice message={state.message} />
        <label className="block text-sm">
          Inbjudningskod för medsökande
          <input className="input mt-1" name="token" value={token} onChange={event => setToken(event.target.value)} disabled={pending} maxLength={64} autoComplete="off" autoCapitalize="none" spellCheck={false} required />
        </label>
        <label className="flex min-h-11 items-start gap-2 text-sm">
          <input type="checkbox" name="confirm" value="1" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={pending} className="mt-0.5 h-5 w-5 shrink-0" required />
          Jag vill delta i ansökan och låta hyresvärden se att jag är medsökande.
        </label>
        {state.message && <p role={state.status === "error" ? "alert" : "status"} className="text-sm">{state.message}</p>}
        <button className="btn-secondary" disabled={pending} type="submit">{pending ? "Accepterar …" : "Acceptera inbjudan"}</button>
      </form>}
    </details>
  );
}
