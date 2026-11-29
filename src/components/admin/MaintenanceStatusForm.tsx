"use client";

import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";
import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";

import { preserveControlledForm } from "@/lib/preserve-controlled-form";

import { useActionState, useEffect, useRef, useState } from "react";
import { updateMaintenanceStatusAction } from "@/app/admin/felanmalan/status-actions";
import type { AdminFormState } from "@/app/admin/actions";
import type { MaintenanceStatus } from "@/lib/database-types";

export function MaintenanceStatusForm({ id, status, options }: { id: string; status: MaintenanceStatus; options: { value: MaintenanceStatus; label: string }[] }) {
  const [next, setNext] = useState(options[0]?.value ?? "");
  const [comment, setComment] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [dirty, setDirty] = useState(false);
  const feedback = useRef<HTMLParagraphElement>(null);
  const [state, action, pending] = useActionState(async (previous: AdminFormState, data: FormData): Promise<AdminFormState> => {
    try { const result = await updateMaintenanceStatusAction(previous, data); if (result.status === "success") setDirty(false); return result; }
    catch { return { status: "error", message: "Statusen kunde inte uppdateras. Kommentaren finns kvar. Kontrollera anslutningen och försök igen." }; }
  }, { status: "idle" } as AdminFormState);
  useEffect(() => { if (state.status === "error") feedback.current?.focus(); }, [state]);
  if (!options.length) return null;
  const needsComment = ["NEEDS_INFO", "REJECTED", "REOPENED"].includes(next);
  const needsConfirmation = next === "CLOSED" || next === "REJECTED";
  return <form ref={preserveControlledForm} onInputCapture={() => setDirty(true)} onChangeCapture={() => setDirty(true)} action={action} className="space-y-3" aria-busy={pending}>
    <UnsavedChangesGuard dirty={dirty} busy={pending} />
    <input type="hidden" name="requestId" value={id} /><input type="hidden" name="expectedStatus" value={status} />
    {state.message && <p ref={feedback} tabIndex={-1} role={state.status === "error" ? "alert" : "status"} className={`rounded-lg p-3 text-sm ${state.status === "error" ? "bg-red-50 text-red-800" : "bg-brand-50 text-brand-800"}`}>{state.message}</p>}
    {state.status === "error" && <SessionRecoveryNotice message={state.message} />}
    <fieldset disabled={pending} className="space-y-3 disabled:opacity-70"><legend className="sr-only">Ändra ärendets status</legend>
      <div><label htmlFor={`status-${id}`} className="label">Nästa steg</label><select id={`status-${id}`} name="toStatus" className="input" value={next} onChange={event => { setNext(event.target.value as MaintenanceStatus); setConfirmed(false); }}>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></div>
      <div><label htmlFor={`comment-${id}`} className="label">Kommentar till hyresgästen {needsComment ? "(obligatorisk)" : "(valfri)"}</label><textarea id={`comment-${id}`} name="comment" value={comment} onChange={event => setComment(event.target.value)} rows={3} maxLength={4000} required={needsComment} className="input" /><p className="mt-1 text-sm text-stone-600">Kommentaren visas i ärendets historik för hyresgästen. Skriv interna uppgifter under Interna anteckningar.</p></div>
      {needsConfirmation && <label className="flex min-h-11 items-start gap-3 rounded-lg border border-stone-200 p-3 text-sm"><input type="checkbox" required checked={confirmed} onChange={event => setConfirmed(event.target.checked)} className="mt-1 h-5 w-5" />Jag bekräftar att ärendet ska {next === "CLOSED" ? "stängas" : "avvisas"}.</label>}
      <button type="submit" disabled={needsConfirmation && !confirmed} className="btn-primary">{pending ? "Uppdaterar …" : "Uppdatera status"}</button>
    </fieldset>
  </form>;
}
