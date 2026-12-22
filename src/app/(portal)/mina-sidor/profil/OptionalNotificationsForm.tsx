"use client";

import { useActionState, useState } from "react";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";
import { updateNotificationPreference, type NotificationPreferenceState } from "./notifications-actions";

export function OptionalNotificationsForm({ initialEnabled }: { initialEnabled: boolean }) {
  const [selection, setSelection] = useState({ original: initialEnabled, value: initialEnabled });
  if (selection.original !== initialEnabled) setSelection({ original: initialEnabled, value: initialEnabled });
  const enabled = selection.value;
  const [state, action, pending] = useActionState(async (previous: NotificationPreferenceState, form: FormData): Promise<NotificationPreferenceState> => {
    try { return await updateNotificationPreference(previous, form); }
    catch { return { status: "error", message: "Anslutningen bröts. Ditt val finns kvar, försök spara igen." }; }
  }, { status: "idle" });
  return <section className="card p-5" aria-labelledby="notification-preferences-title">
    <h2 id="notification-preferences-title" className="font-semibold">Meddelandeinställningar</h2>
    <p id="optional-notices-help" className="mt-2 text-sm text-stone-600">Välj om du vill få frivillig information i inkorgen på Mina sidor. Viktiga meddelanden om ditt boende och dina ärenden visas alltid.</p>
    <form ref={preserveControlledForm} action={action} className="mt-4 space-y-3" aria-busy={pending}>
      <SessionRecoveryNotice message={state.message} />
      <input type="hidden" name="expectedEnabled" value={String(initialEnabled)} />
      <input type="hidden" name="optionalNotificationsEnabled" value={String(enabled)} />
      <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={enabled} onChange={event => setSelection({ original: initialEnabled, value: event.target.checked })} disabled={pending} aria-describedby="optional-notices-help" className="h-5 w-5" />Ta emot frivillig information i Mina sidor</label>
      <p className="text-sm text-stone-600">Valet gäller även e-postaviseringar om frivillig information när tjänsten är aktiverad. Det påverkar inte kontomejl, viktiga driftmeddelanden eller besked i dina ärenden.</p>
      <button type="submit" className="btn-secondary" disabled={pending}>{pending ? "Sparar …" : "Spara meddelandeinställning"}</button>
      {state.message && (state.status !== "success" || (state.saved === enabled && enabled === initialEnabled)) && <p role={state.status === "error" ? "alert" : "status"} className={state.status === "error" ? "form-error" : "text-sm text-brand-800"}>{state.message}</p>}
    </form>
  </section>;
}
