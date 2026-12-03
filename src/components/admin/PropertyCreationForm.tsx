"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPropertyAction, type AdminFormState } from "@/app/admin/actions";
import { ActionForm } from "./ActionForm";

export function PropertyCreationForm({ scope, children }: { scope: string; children: ReactNode }) {
  const storageKey = `property-create-operation:${scope}`;
  const attempt = useRef<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [confirmedRestart, setConfirmedRestart] = useState(false);

  function readAttempt() {
    try { return sessionStorage.getItem(storageKey); } catch { return null; }
  }

  useEffect(() => {
    try {
      setUnconfirmed(Boolean(sessionStorage.getItem(storageKey)));
    } catch { /* The same open form can still retry with its in-memory ID. */ }
  }, [storageKey]);

  function clearAttempt() {
    attempt.current = null;
    try { sessionStorage.removeItem(storageKey); } catch { /* The current form still forgets the confirmed operation. */ }
    setUnconfirmed(false);
    setConfirmedRestart(false);
  }

  async function submit(previous: AdminFormState, data: FormData) {
    const operationId = attempt.current ?? readAttempt() ?? crypto.randomUUID();
    attempt.current = operationId;
    try { sessionStorage.setItem(storageKey, operationId); } catch { /* Use the ID retained in memory. */ }
    data.set("operationId", operationId);
    try {
      const state = await createPropertyAction(previous, data);
      if (state.status === "success" && typeof state.data?.propertyId === "string") clearAttempt();
      else if (state.data?.retrySameRequest === true) setUnconfirmed(true);
      return state;
    } catch {
      setUnconfirmed(true);
      return { status: "error" as const, message: "Svaret uteblev. Försök igen med samma uppgifter för att få fastighetens kvittens." };
    }
  }

  return (
    <ActionForm action={submit} submitLabel={unconfirmed ? "Kontrollera samma försök" : "Skapa fastighet"}
      renderResult={({ propertyId }) => typeof propertyId === "string"
        ? <Link className="btn-primary" href={`/admin/fastigheter/${encodeURIComponent(propertyId)}`}>Öppna fastigheten</Link>
        : null}>
      {children}
      {unconfirmed && (
        <div className="space-y-3 rounded-lg bg-amber-50 p-3 text-sm text-stone-700">
          <p role="status">Ett tidigare försök väntar på bekräftelse. Skicka samma uppgifter igen för att hämta kvittensen.</p>
          <Link className="inline-block text-brand-700 underline" href="/admin/fastigheter">Kontrollera fastighetslistan</Link>
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" checked={confirmedRestart} onChange={event => setConfirmedRestart(event.target.checked)} />
            Jag har kontrollerat fastighetslistan och vill börja ett nytt försök.
          </label>
          <button type="button" className="btn-secondary" disabled={!confirmedRestart} onClick={clearAttempt}>Börja ett nytt försök</button>
        </div>
      )}
    </ActionForm>
  );
}
