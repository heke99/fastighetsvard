"use client";

import { useActionState, useId, useState } from "react";
import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";
import { submitApplicationSupplementAction, type OfferFormState } from "../actions";

const initialState: OfferFormState = { status: "idle" };

export function ApplicationSupplementForm({ applicationId, requestId }: { applicationId: string; requestId: string }) {
  const [state, action, pending] = useActionState(async (previous: OfferFormState, form: FormData): Promise<OfferFormState> => {
    try { return await submitApplicationSupplementAction(previous, form); }
    catch { return { status: "error", message: "Svaret kunde inte bekräftas. Din komplettering finns kvar så att du kan försöka igen." }; }
  }, initialState);
  const [answer, setAnswer] = useState("");
  const [original, setOriginal] = useState(requestId);
  const feedbackId = useId();
  if (original !== requestId) return <div role="alert" className="space-y-2">
    <p>Frågan har ändrats. Ditt tidigare svar skickas inte till den nya frågan.</p>
    {answer && <p className="whitespace-pre-wrap break-words">{answer}</p>}
    <button className="btn-secondary" type="button" onClick={() => { setAnswer(""); setOriginal(requestId); }}>Börja ett nytt svar</button>
  </div>;
  if (state.status === "success" && state.requestId === requestId) return <p role="status" className="rounded-lg bg-brand-50 p-3 text-sm text-brand-800">{state.message}</p>;
  return (
    <form ref={preserveControlledForm} action={action} className="space-y-2" aria-busy={pending}>
      <UnsavedChangesGuard dirty={Boolean(answer)} busy={pending} />
      <SessionRecoveryNotice message={state.message} />
      <input type="hidden" name="requestId" value={original} />
      <input type="hidden" name="applicationId" value={applicationId} />
      <label className="block font-medium text-stone-800">
        Ditt svar
        <textarea name="answer" value={answer} onChange={(event) => setAnswer(event.target.value)}
                  className="input mt-1" rows={4} maxLength={4000} disabled={pending} required aria-invalid={state.status === "error" || undefined} aria-describedby={state.status === "error" ? feedbackId : undefined} />
      </label>
      {state.status === "error" && <p id={feedbackId} role="alert" className="form-error">{state.message}</p>}
      <p className="text-xs text-stone-600">{answer.length} av 4 000 tecken</p>
      <button type="submit" disabled={pending} className="btn-primary">
        {pending ? "Skickar …" : "Skicka komplettering"}
      </button>
    </form>
  );
}
