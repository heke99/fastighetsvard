"use client";

import { useActionState } from "react";
import { acceptCoApplicantInvite, createCoApplicantInvite, type CoApplicantState } from "./coapplicant-actions";

const initial: CoApplicantState = { status: "idle" };

export function CreateCoApplicantInviteForm({ applicationId }: { applicationId: string }) {
  const [state, action, pending] = useActionState(createCoApplicantInvite, initial);
  return (
    <form action={action} className="card space-y-3 p-5">
      <input type="hidden" name="applicationId" value={applicationId} />
      <h2 className="font-semibold">Bjud in en medsökande</h2>
      <label className="block text-sm">
        Medsökandens e-postadress
        <input className="input mt-1" type="email" name="email" maxLength={254} required />
      </label>
      {state.message && <p role="alert" className="text-sm">{state.message}</p>}
      {state.code && (
        <label className="block text-sm">
          Dela koden med medsökanden. Koden gäller i sju dagar och kan användas under Mina ansökningar.
          <input className="input mt-1 font-mono" value={state.code} readOnly onFocus={(event) => event.target.select()} />
        </label>
      )}
      <button className="btn-secondary" disabled={pending} type="submit">Skapa inbjudningskod</button>
    </form>
  );
}

export function AcceptCoApplicantInviteForm() {
  const [state, action, pending] = useActionState(acceptCoApplicantInvite, initial);
  return (
    <details className="card p-5">
      <summary className="cursor-pointer font-semibold">Använd en inbjudningskod</summary>
      <form action={action} className="mt-3 space-y-3">
        <label className="block text-sm">
          Inbjudningskod för medsökande
          <input className="input mt-1" name="token" maxLength={64} autoComplete="off" required />
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="confirm" value="1" required />
          Jag vill delta i ansökan och låta hyresvärden se att jag är medsökande.
        </label>
        {state.message && <p role={state.status === "error" ? "alert" : "status"} className="text-sm">{state.message}</p>}
        <button className="btn-secondary" disabled={pending} type="submit">Acceptera inbjudan</button>
      </form>
    </details>
  );
}
