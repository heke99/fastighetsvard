"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";
import { signContractAction, terminateContractAction, type ContractFormState } from "./actions";

const initialState: ContractFormState = { status: "idle" };

export function SignContractForm({ contractId, documentHash }: { contractId: string; documentHash: string }) {
  const [state, formAction, pending] = useActionState(signContractAction, initialState);
  const router = useRouter();
  const [code, setCode] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  useEffect(() => { setCode(""); setConfirmed(false); }, [state.challengeId]);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!state.expiresAt) return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [state.expiresAt]);
  const expiry = state.expiresAt ? Date.parse(state.expiresAt) : NaN;
  const remaining = now && Number.isFinite(expiry) ? Math.max(0, Math.ceil((expiry - now) / 1000)) : null;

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
      {challengeRequested && state.maskedDestination && <p className="text-sm text-stone-600">Kod skickad till {state.maskedDestination}.</p>}
      {challengeRequested && remaining !== null && <p id="signing-expiry" className="text-sm text-stone-600">{remaining === 0 ? "Kodens visade giltighetstid är slut. Begär en ny kod om signeringen inte går igenom." : `Kodens återstående giltighetstid: ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`}</p>}
      {state.status === "code_sent" && (
        <div role="status" className="rounded-lg bg-brand-50 p-3 text-sm text-brand-800">
          {state.message} {state.maskedDestination ? `Adress: ${state.maskedDestination}` : null}
        </div>
      )}

      {!challengeRequested ? (
        <button type="submit" name="operation" value="request_code" disabled={pending || state.requiresReload} className="btn-primary">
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
              required
              aria-describedby={state.expiresAt ? "signing-expiry" : undefined}
              className="input max-w-xs font-mono tracking-[0.3em]"
            />
          </div>
          <label className="flex items-start gap-2 text-sm text-stone-700">
            <input type="checkbox" name="confirm" value="1" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} required className="mt-0.5 h-5 w-5 shrink-0 rounded border-stone-300 text-brand-700" />
            <span>Jag har läst avtalsfilen och bilagorna och godkänner den här avtalsversionen.</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" name="operation" value="verify_code" disabled={pending} className="btn-primary">
              {pending ? "Verifierar …" : "Verifiera och signera"}
            </button>
            <button type="submit" name="operation" value="request_code" formNoValidate disabled={pending} className="btn-secondary">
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
  idempotencyKey,
}: {
  contractId: string;
  earliestEndDate: string;
  idempotencyKey: string;
}) {
  const [state, formAction, pending] = useActionState(terminateContractAction, initialState);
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
    <form action={formAction} className="mt-4 space-y-3" aria-busy={pending}>
      <input type="hidden" name="contractId" value={contractId} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      {state.status === "error" && (
        <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-800">
          {state.message}
        </div>
      )}
      <div>
        <label htmlFor="moveOutDate" className="label">Önskat utflyttningsdatum</label>
        <input
          id="moveOutDate"
          name="moveOutDate"
          type="date"
          min={earliestEndDate}
          value={moveOutDate} onChange={event => setMoveOutDate(event.target.value)}
          required
          className="input max-w-xs"
        />
      </div>
      <div>
        <label htmlFor="reason" className="label">Anledning (valfritt)</label>
        <textarea id="reason" name="reason" rows={3} maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} className="input" />
        <div className="mt-3 rounded-lg bg-stone-50 p-3 text-sm"><p className="font-semibold">Din uppsägningsbegäran</p><p>Önskat utflyttningsdatum: {moveOutDate || "Ej valt"}</p><p>Tidigaste möjliga slutdatum: {earliestEndDate}</p></div>
      </div>
      <label className="flex items-start gap-2 text-sm text-stone-700">
        <input type="checkbox" name="confirm" value="1" required checked={confirmed} onChange={event => setConfirmed(event.target.checked)} className="mt-0.5 h-5 w-5" />
        <span>Jag förstår att uppsägningen registreras för granskning och att avtalet fortsätter gälla under uppsägningstiden.</span>
      </label>
      <button type="submit" disabled={pending} className="btn-secondary border-orange-300 text-orange-800 hover:bg-orange-50">
        {pending ? "Skickar uppsägning …" : "Skicka uppsägning"}
      </button>
    </form>
  );
}
