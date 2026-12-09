"use client";

import { unstable_rethrow } from "next/navigation";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import type { AdminFormState } from "@/app/admin/actions";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";

const initialState: AdminFormState = { status: "idle" };

/**
 * Destruktiv åtgärd med obligatorisk bekräftelse.
 *
 * Knappen öppnar först en bekräftelse som beskriver exakt vad som tas bort och
 * vilka konsekvenser det får. Under pågående anrop är knappen låst, vilket
 * hindrar dubbelklick från att skicka två raderingar.
 */
export function DangerActionForm({
  action,
  label,
  confirmTitle,
  confirmDescription,
  confirmLabel,
  pendingLabel = "Raderar …",
  fields,
}: {
  action: (prev: AdminFormState, formData: FormData) => Promise<AdminFormState>;
  label: string;
  confirmTitle: string;
  confirmDescription: string;
  confirmLabel?: string;
  pendingLabel?: string;
  fields: Record<string, string>;
}) {
  const [state, formAction, pending] = useActionState(async (previous: AdminFormState, data: FormData): Promise<AdminFormState> => {
    try { return await action(previous, data); }
    catch (error) {
      unstable_rethrow(error);
      return { status: "error", message: "Åtgärden kunde inte bekräftas. Kontrollera om ändringen genomförts innan du försöker igen." };
    }
  }, initialState);
  const [confirming, setConfirming] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const confirmationId = useId();
  const feedback = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (state.status !== "idle") feedback.current?.focus();
  }, [state]);

  useEffect(() => {
    if (confirming) cancel.current?.focus();
    else if (restoreFocus.current) {
      trigger.current?.focus();
      restoreFocus.current = false;
    }
  }, [confirming]);

  return (
    <div className="space-y-2">
      {state.status === "error" && (
        <p ref={feedback} tabIndex={-1} role="alert" className="rounded-lg bg-red-50 p-2 text-sm font-medium text-red-800">
          {state.message}
        </p>
      )}
      {state.status === "error" && <SessionRecoveryNotice message={state.message} />}
      {state.status === "success" && (
        <p ref={feedback} tabIndex={-1} role="status" className="rounded-lg bg-brand-50 p-2 text-sm font-medium text-brand-800">
          {state.message}
        </p>
      )}

      {state.status === "success" ? null : !confirming ? (
        <button
          ref={trigger}
          type="button"
          onClick={() => { restoreFocus.current = true; setConfirming(true); }}
          className="min-h-11 rounded border border-red-300 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50"
        >
          {label}
        </button>
      ) : (
        <form action={formAction} aria-busy={pending} aria-labelledby={confirmationId} onKeyDown={(event) => {
          if (event.key === "Escape" && !pending) { event.preventDefault(); setConfirming(false); }
        }} className="rounded-lg border border-red-200 bg-red-50 p-3">
          {Object.entries(fields).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <p id={confirmationId} className="text-xs font-semibold text-red-900">{confirmTitle}</p>
          <p className="mt-1 text-xs text-red-800">{confirmDescription}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={pending}
              className="min-h-11 rounded bg-red-700 px-3 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60"
            >
              {pending ? pendingLabel : confirmLabel ?? "Ja, radera"}
            </button>
            <button
              type="button"
              ref={cancel}
              onClick={() => setConfirming(false)}
              disabled={pending}
              className="min-h-11 rounded border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
            >
              Avbryt
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
