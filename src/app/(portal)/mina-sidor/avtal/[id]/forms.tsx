"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";
import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { signContractAction, terminateContractAction, type ContractFormState } from "./actions";

const initialState: ContractFormState = { status: "idle" };

export function SignContractForm({ contractId, documentHash }: { contractId: string; documentHash: string }) {
  const deliveryOperation = useRef<string | null>(null);
  const storageKey = `faddebo:signing-delivery:${contractId}:${documentHash}`;
  const [state, formAction, pending] = useActionState(async (previous: ContractFormState, form: FormData): Promise<ContractFormState> => {
    const requestingCode = form.get("operation") === "request_code";
    if (requestingCode) {
      if (!deliveryOperation.current) {
        try { deliveryOperation.current = sessionStorage.getItem(storageKey); } catch { /* Continue in memory. */ }
      }
      deliveryOperation.current ??= crypto.randomUUID();
      try { sessionStorage.setItem(storageKey, deliveryOperation.current); } catch { /* Continue in memory. */ }
      form.set("deliveryOperationId", deliveryOperation.current);
    }
    try {
      const result = await signContractAction(previous, form);
      if (requestingCode && (result.status === "code_sent" || result.restartCodeRequest || result.requiresReload)) {
        deliveryOperation.current = null;
        try { sessionStorage.removeItem(storageKey); } catch { /* The in-memory operation was cleared. */ }
      }
      return result;
    } catch {
      return {
        ...previous, status: "error",
        message: requestingCode
          ? "Svaret för kodbegäran uteblev. Försök igen med samma begäran."
          : "Signeringssvaret kunde inte hämtas. Din kod och bekräftelse finns kvar. Försök igen eller kontrollera avtalets status.",
      };
    }
  }, initialState);
  const router = useRouter();
  const [code, setCode] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  useEffect(() => { setCode(""); setConfirmed(false); }, [state.challengeId]);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!state.expiresAt && !state.retryAt) return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [state.expiresAt, state.retryAt]);
  const expiry = state.expiresAt ? Date.parse(state.expiresAt) : NaN;
  const remaining = now && Number.isFinite(expiry) ? Math.max(0, Math.ceil((expiry - now) / 1000)) : null;
  const retry = state.retryAt ? Date.parse(state.retryAt) : NaN;
  const retryRemaining = Number.isFinite(retry) ? Math.max(0, Math.ceil((retry - (now || Date.now())) / 1000)) : 0;

  if (state.status === "success") {
    return (
      <div role="status" className="mt-4 rounded-lg bg-brand-50 p-3 text-sm font-medium text-brand-800">
        <p>{state.message}</p><p className="mt-1 font-normal">Övriga avtalsparter kan fortfarande behöva signera. <a href="#parter" className="underline">Se status under Avtalsparter</a>.</p>
      </div>
    );
  }

  const challengeRequested = Boolean(state.challengeId);

  // Use a native listener: React disables delegated onReset during its commit.
  // A new challenge clears these controlled fields explicitly in the effect above.
  return (
    <form ref={preserveControlledForm} action={formAction} className="mt-4 space-y-3" aria-busy={pending}>
      <UnsavedChangesGuard dirty={Boolean(code || confirmed || state.challengeId)} busy={pending} />
      <ol aria-label="Signeringssteg" className="grid gap-2 text-sm sm:grid-cols-3"><li className="rounded-lg bg-stone-100 p-2">1. Läs avtalsfilerna</li><li aria-current={!challengeRequested ? "step" : undefined} className={`rounded-lg p-2 ${!challengeRequested ? "bg-brand-100 font-semibold" : "bg-stone-100"}`}>2. Begär kod</li><li aria-current={challengeRequested ? "step" : undefined} className={`rounded-lg p-2 ${challengeRequested ? "bg-brand-100 font-semibold" : "bg-stone-100"}`}>3. Godkänn och signera</li></ol>
      <input type="hidden" name="contractId" value={contractId} />
      <input type="hidden" name="documentHash" value={documentHash} />
      {state.challengeId && <input type="hidden" name="challengeId" value={state.challengeId} />}

      {state.status === "error" && (
        <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-800">
          {state.message}
          {state.requiresReload && <button type="button" onClick={() => router.refresh()} className="btn-secondary mt-2">Hämta aktuellt avtal</button>}
        </div>
      )}
      <SessionRecoveryNotice message={state.message} />
      {retryRemaining > 0 && state.retryAt ? <p id="signing-resend" className="text-sm text-stone-700">Du kan begära en ny kod {formatViewingDateTime(state.retryAt)}. Återstår {Math.floor(retryRemaining / 60)}:{String(retryRemaining % 60).padStart(2, "0")}.</p>
        : challengeRequested && <p id="signing-resend" className="text-sm text-stone-600">Du kan begära en ny kod nu. Den tidigare koden ersätts.</p>}
      {challengeRequested && state.maskedDestination && <p className="text-sm text-stone-600">Kod skickad till {state.maskedDestination}.</p>}
      {challengeRequested && remaining !== null && <p id="signing-expiry" className="text-sm text-stone-600">{remaining === 0 ? "Kodens visade giltighetstid är slut. Begär en ny kod om signeringen inte går igenom." : `Kodens återstående giltighetstid: ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`}</p>}
      {state.status === "code_sent" && (
        <div role="status" className="rounded-lg bg-brand-50 p-3 text-sm text-brand-800">
          {state.message} {state.maskedDestination ? `Adress: ${state.maskedDestination}` : null}
        </div>
      )}

      {!challengeRequested ? (
        <button type="submit" name="operation" value="request_code" disabled={pending || state.requiresReload || retryRemaining > 0} className="btn-primary" aria-describedby={challengeRequested || retryRemaining > 0 ? "signing-resend" : undefined}>
          {pending ? "Skickar kod …" : "Skicka signeringskod"}
        </button>
      ) : (
        <>
          <div>
            <label htmlFor="signing-code" className="label">Sexsiffrig signeringskod</label>
            <input
              id="signing-code"
              name="code"
              value={code}
              onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              minLength={6}
              maxLength={6}
              disabled={pending}
              required
              aria-describedby={state.expiresAt ? "signing-expiry" : undefined}
              className="input max-w-xs font-mono tracking-[0.3em]"
            />
          </div>
          <label className="flex min-h-11 items-start gap-2 text-sm text-stone-700">
            <input type="checkbox" name="confirm" value="1" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={pending} required className="mt-0.5 h-5 w-5 shrink-0 rounded border-stone-300 text-brand-700" />
            <span>Jag har läst avtalsfilen och bilagorna och godkänner den här avtalsversionen.</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" name="operation" value="verify_code" disabled={pending} className="btn-primary">
              {pending ? "Verifierar …" : "Verifiera och signera"}
            </button>
            <button type="submit" name="operation" value="request_code" formNoValidate disabled={pending || retryRemaining > 0} className="btn-secondary" aria-describedby={challengeRequested || retryRemaining > 0 ? "signing-resend" : undefined}>
              Skicka ny kod
            </button>
          </div>
        </>
      )}
    </form>
  );
}

export function TerminateContractForm({
  contractId,
  earliestEndDate,
  fixedEndDate,
  idempotencyKey,
}: {
  contractId: string;
  earliestEndDate: string;
  fixedEndDate?: string;
  idempotencyKey: string;
}) {
  const [state, formAction, pending] = useActionState(async (previous: ContractFormState, form: FormData): Promise<ContractFormState> => {
    try { return await terminateContractAction(previous, form); }
    catch { return { status: "error", message: "Uppsägningssvaret kunde inte hämtas. Dina uppgifter finns kvar. Försök igen eller kontrollera avtalets status." }; }
  }, initialState);
  const [moveOutDate, setMoveOutDate] = useState(earliestEndDate);
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  if (state.status === "success") {
    return (
      <div role="status" className="mt-4 rounded-lg bg-brand-50 p-3 text-sm font-medium text-brand-800">
        {state.message}
      </div>
    );
  }

  return (
    <form ref={preserveControlledForm} action={formAction} className="mt-4 space-y-3" aria-busy={pending}>
      <input type="hidden" name="contractId" value={contractId} />
      <UnsavedChangesGuard dirty={moveOutDate !== earliestEndDate || Boolean(reason) || confirmed} busy={pending} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      {state.status === "error" && (
        <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-800">
          {state.message}
        </div>
      )}
      <SessionRecoveryNotice message={state.message} />
      <div>
        <label htmlFor="moveOutDate" className="label">Önskat utflyttningsdatum</label>
        <input
          id="moveOutDate"
          name="moveOutDate"
          type="date"
          min={earliestEndDate}
          max={fixedEndDate}
          value={moveOutDate} onChange={event => setMoveOutDate(event.target.value)}
          required
          disabled={pending}
          className="input max-w-xs"
        />
      </div>
      <div>
        <label htmlFor="reason" className="label">Anledning (valfritt)</label>
        <textarea id="reason" name="reason" rows={3} maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} disabled={pending} className="input" />
        <div className="mt-3 rounded-lg bg-stone-50 p-3 text-sm"><p className="font-semibold">Din uppsägningsbegäran</p><p>Önskat utflyttningsdatum: {moveOutDate || "Ej valt"}</p><p>Tidigaste möjliga slutdatum: {earliestEndDate}</p></div>
      </div>
      <label className="flex min-h-11 items-start gap-2 text-sm text-stone-700">
        <input type="checkbox" name="confirm" value="1" required checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={pending} className="mt-0.5 h-5 w-5 shrink-0" />
        <span>Jag förstår att uppsägningen registreras för granskning och att avtalet fortsätter gälla under uppsägningstiden.</span>
      </label>
      <button type="submit" disabled={pending} className="btn-secondary border-orange-300 text-orange-800 hover:bg-orange-50">
        {pending ? "Skickar uppsägning …" : "Skicka uppsägning"}
      </button>
    </form>
  );
}
