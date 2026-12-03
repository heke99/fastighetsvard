"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";
import { viewingBookingAction, type ViewingActionState } from "@/app/(portal)/mina-sidor/visningar/actions";

export function ViewingBookingForm({ id, intent, checkingWaitlist = false }: { id: string; intent: "book" | "cancel"; checkingWaitlist?: boolean }) {
  const [confirming, setConfirming] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null), confirm = useRef<HTMLButtonElement>(null), wasConfirming = useRef(false);
  useEffect(() => {
    if (confirming) confirm.current?.focus();
    else if (wasConfirming.current) trigger.current?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);
  const [state, action, pending] = useActionState(async (previous: ViewingActionState, form: FormData): Promise<ViewingActionState> => {
    try { return await viewingBookingAction(previous, form); }
    catch { return { status: "error", message: "Svaret uteblev. Kontrollera dina visningar eller försök igen." }; }
  }, { status: "idle" });
  if (state.status === "success" && !(checkingWaitlist && state.waitlisted)) {
    return <p role="status" className="text-sm font-medium text-brand-800">{state.message}</p>;
  }
  const submitLabel = intent === "cancel" ? "Ja, avboka" : checkingWaitlist ? "Kontrollera ledig plats" : "Boka visning";
  return (
    <form action={action} className="max-w-64 space-y-2 text-sm" aria-busy={pending}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="intent" value={intent} />
      {intent === "cancel" && !confirming ? <button ref={trigger} type="button" className="btn-secondary" onClick={() => setConfirming(true)}>Avboka</button> : <>
        {intent === "cancel" && <p>Vill du avboka den här visningen? Din plats eller köplats lämnas tillbaka.</p>}
        <div className="flex flex-wrap gap-2"><button ref={confirm} type="submit" disabled={pending} className="btn-secondary">{pending ? "Sparar …" : submitLabel}</button>
        {intent === "cancel" && <button type="button" disabled={pending} className="btn-secondary" onClick={() => setConfirming(false)}>Behåll bokningen</button>}</div>
      </>}
      {state.status === "error" && <p role="alert" className="form-error">{state.message}</p>}
      {state.status === "success" && <p role="status" className="text-sm text-stone-600">Du står kvar på väntelistan.</p>}
      <SessionRecoveryNotice message={state.message} />
    </form>
  );
}
