"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";
import { requestEmailChange, type EmailChangeState } from "./email-actions";

export function EmailChangeForm({ currentEmail }: { currentEmail: string }) {
  const [dirty, setDirty] = useState(false);
  const [email, setEmail] = useState("");
  const feedback = useRef<HTMLDivElement>(null);
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [receipt, action, pending] = useActionState(async (previous: EmailChangeState, form: FormData): Promise<EmailChangeState> => {
    setSubmitted(String(form.get("newEmail") ?? ""));
    try { const result = await requestEmailChange(previous,form); if (result.status === "success") setDirty(false); return result; }
    catch { return { status: "error", message: "Svaret kunde inte bekräftas. Kontrollera inkorgen innan du försöker igen. Din inmatning finns kvar." }; }
  }, { status: "idle" });
  const state: EmailChangeState = !pending && submitted === email ? receipt : { status: "idle" };
  useEffect(() => { if (state.status === "error") feedback.current?.focus(); }, [state]);
  return <><UnsavedChangesGuard dirty={dirty} busy={pending}/><section id="byt-epost" className="card space-y-4 p-5">
    <h2 className="text-lg font-semibold">Byt e-postadress</h2><p className="text-sm text-stone-600">Din verifierade adress används för inloggning och kontakt: <strong className="break-words">{currentEmail}</strong>. Bytet träder i kraft efter e-postverifiering.</p>
    <form ref={preserveControlledForm} action={action} noValidate aria-busy={pending} className="space-y-3">
      {state.status !== "idle" && <div ref={feedback} tabIndex={-1} role={state.status === "error" ? "alert" : "status"} className={`rounded-lg p-3 text-sm ${state.status === "error" ? "bg-red-50 text-red-800" : "bg-brand-50 text-brand-800"}`}>{state.message ?? state.fieldError}{state.status === "success" && <strong className="block break-all">{submitted}</strong>}</div>}
      <label htmlFor="newEmail" className="label">Ny e-postadress</label><input id="newEmail" name="newEmail" type="email" autoComplete="email" maxLength={320} required value={email} disabled={pending} onChange={event => { setDirty(true); setSubmitted(null); setEmail(event.target.value); }} aria-invalid={state.fieldError ? true : undefined} aria-describedby={state.fieldError ? "newEmail-error" : undefined} className="input"/>
      {state.fieldError && <p id="newEmail-error" className="text-sm text-red-800">{state.fieldError}</p>}
      <SessionRecoveryNotice message={state.message}/>
      <button type="submit" className="btn-primary" disabled={pending}>{pending ? "Begär adressbyte …" : "Begär verifierat adressbyte"}</button>
    </form>
  </section></>;
}
