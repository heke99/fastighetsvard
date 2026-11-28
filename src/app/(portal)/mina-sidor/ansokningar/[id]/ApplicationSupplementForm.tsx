"use client";

import { useActionState, useState } from "react";
import { submitApplicationSupplementAction, type OfferFormState } from "../actions";

const initialState: OfferFormState = { status: "idle" };

export function ApplicationSupplementForm({ applicationId }: { applicationId: string }) {
  const [state, action, pending] = useActionState(submitApplicationSupplementAction, initialState);
  const [answer, setAnswer] = useState("");
  if (state.status === "success") return <p role="status" className="rounded-lg bg-brand-50 p-3 text-sm text-brand-800">{state.message}</p>;
  return (
    <form action={action} className="space-y-2" aria-busy={pending}>
      <input type="hidden" name="applicationId" value={applicationId} />
      <label className="block font-medium text-stone-800">
        Ditt svar
        <textarea name="answer" value={answer} onChange={(event) => setAnswer(event.target.value)}
                  className="input mt-1" rows={4} maxLength={4000} required />
      </label>
      {state.status === "error" && <p role="alert" className="form-error">{state.message}</p>}
      <p className="text-xs text-stone-600">{answer.length} av 4 000 tecken</p>
      <button type="submit" disabled={pending} className="btn-primary">
        {pending ? "Skickar …" : "Skicka komplettering"}
      </button>
    </form>
  );
}
