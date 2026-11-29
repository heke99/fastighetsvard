"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";
import { respondToOfferAction, type OfferFormState } from "./actions";

const initialState: OfferFormState = { status: "idle" };

export function OfferResponseForm({ offerId, idempotencyKey }: { offerId: string; idempotencyKey: string }) {
  const [state, formAction, pending] = useActionState(async (previous: OfferFormState, form: FormData): Promise<OfferFormState> => {
    try { return await respondToOfferAction(previous, form); }
    catch { return { status: "error", message: "Ditt svar kunde inte bekräftas. Ditt val finns kvar. Försök igen eller kontrollera ansökans status." }; }
  }, initialState);
  const [response, setResponse] = useState<"accept" | "decline" | null>(null);

  if (state.status === "success") return (
    <div role="status" className="mt-3 space-y-2 rounded-lg bg-brand-50 p-3 text-sm font-medium text-brand-800">
      <p>{state.message}</p>
      {response === "accept" && <Link href="/mina-sidor/avtal" className="btn-primary">Till mina avtal</Link>}
    </div>
  );

  return (
    <div className="mt-3 space-y-3">
      {response === null ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setResponse("accept")} className="btn-primary">Acceptera erbjudandet</button>
          <button type="button" onClick={() => setResponse("decline")} className="btn-secondary">Tacka nej</button>
        </div>
      ) : (
        <form action={formAction} className="space-y-3 rounded-lg border border-stone-200 bg-white p-4" aria-busy={pending}>
          <input type="hidden" name="offerId" value={offerId} />
          <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
          <input type="hidden" name="response" value={response} />
          <p className="font-semibold text-stone-900">{response === "accept" ? "Bekräfta att du vill acceptera" : "Bekräfta att du vill tacka nej"}</p>
          <p className="text-sm text-stone-600">{response === "accept" ? "Kontrollera hyran och tillträdesdatumet ovan. När du accepterar skapas ett avtal som du sedan behöver läsa och signera." : "Erbjudandet avslutas om du tackar nej. Ditt svar sparas i ansökningens historik."}</p>
          {state.status === "error" && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{state.message}</p>}
          <SessionRecoveryNotice message={state.message} />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pending} className="btn-primary">{pending ? "Sparar ditt svar …" : response === "accept" ? "Bekräfta och acceptera" : "Bekräfta att tacka nej"}</button>
            <button type="button" disabled={pending} className="btn-secondary" onClick={() => setResponse(null)}>Avbryt</button>
          </div>
        </form>
      )}
    </div>
  );
}
