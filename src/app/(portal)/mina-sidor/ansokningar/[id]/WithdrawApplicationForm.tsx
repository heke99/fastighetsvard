"use client";

import { useActionState } from "react";
import { withdrawApplicationAction, type OfferFormState } from "../actions";

const initialState: OfferFormState = { status: "idle" };

export function WithdrawApplicationForm({ applicationId }: { applicationId: string }) {
  const [state, action, pending] = useActionState(async (previous: OfferFormState, form: FormData): Promise<OfferFormState> => {
    try { return await withdrawApplicationAction(previous, form); }
    catch { return { status: "error", message: "Återkallelsen kunde inte bekräftas. Försök igen eller kontrollera ansökans status." }; }
  }, initialState);
  if (state.status === "success") return <p role="status" className="rounded-lg bg-brand-50 p-3 text-sm text-brand-800">{state.message}</p>;
  return (
    <details className="card p-5">
      <summary className="min-h-11 cursor-pointer py-2 font-semibold">Återkalla ansökan</summary>
      <form action={action} className="mt-3 space-y-3" aria-busy={pending}>
        <input type="hidden" name="applicationId" value={applicationId} />
        <p className="text-sm text-stone-600">Ansökan stängs och visas som återkallad i din historik.</p>
        {state.status === "error" && <p role="alert" className="form-error">{state.message}</p>}
        <button className="btn-secondary" type="submit" disabled={pending}>
          {pending ? "Återkallar …" : "Bekräfta återkallelse"}
        </button>
      </form>
    </details>
  );
}
