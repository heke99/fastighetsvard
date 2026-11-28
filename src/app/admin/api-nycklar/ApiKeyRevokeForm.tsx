"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import type { AdminFormState } from "../actions";
import { revokeApiKeyFormAction } from "./revoke-action";

export function ApiKeyRevokeForm({ id, name }: { id: string; name: string }) {
  const [confirming, setConfirming] = useState(false);
  const feedback = useRef<HTMLParagraphElement>(null);
  const [state, action, pending] = useActionState(async (previous: AdminFormState, data: FormData): Promise<AdminFormState> => {
    try { return await revokeApiKeyFormAction(previous, data); }
    catch { return { status: "error", message: "Nyckeln kunde inte spärras. Kontrollera anslutningen och försök igen." }; }
  }, { status: "idle" } as AdminFormState);
  useEffect(() => { if (state.status === "error") feedback.current?.focus(); }, [state]);
  return <div className="space-y-3">{state.message && <p ref={feedback} tabIndex={-1} role={state.status === "error" ? "alert" : "status"} className={`rounded-lg p-3 text-sm ${state.status === "error" ? "bg-red-50 text-red-800" : "bg-brand-50 text-brand-800"}`}>{state.message}</p>}{!confirming ? <button className="btn-secondary text-red-800" type="button" onClick={() => setConfirming(true)}>Spärra nyckeln</button> : <form action={action} className="space-y-3 rounded-lg border border-red-200 bg-red-50 p-4"><input type="hidden" name="apiKeyId" value={id} /><input type="hidden" name="confirm" value="yes" /><h3 className="font-semibold text-red-900">Spärra {name}?</h3><p className="text-sm text-red-900">Integrationer som använder denna nyckel slutar få åtkomst. Skapa och byt till en ny nyckel först om integrationen ska fortsätta fungera.</p><div className="flex flex-wrap gap-2"><button type="submit" disabled={pending} className="btn-primary bg-red-700 hover:bg-red-800">{pending ? "Spärrar …" : "Ja, spärra nyckeln"}</button><button type="button" disabled={pending} onClick={() => setConfirming(false)} className="btn-secondary">Avbryt</button></div></form>}</div>;
}
