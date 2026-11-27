"use client";

import { useActionState } from "react";
import { withdrawApplicationAction, type OfferFormState } from "../actions";

const initialState: OfferFormState = { status: "idle" };

export function WithdrawApplicationForm({ applicationId }: { applicationId: string }) {
  const [state, action, pending] = useActionState(withdrawApplicationAction, initialState);
  return (
    <details className="card p-5">
      <summary className="cursor-pointer font-semibold">Återkalla ansökan</summary>
      <form action={action} className="mt-3 space-y-3">
        <input type="hidden" name="applicationId" value={applicationId} />
        <p className="text-sm text-stone-600">Ansökan stängs och visas som återkallad i din historik.</p>
        {state.status === "error" && <p role="alert" className="form-error">{state.message}</p>}
        <button className="btn-secondary" type="submit" disabled={pending || state.status === "success"}>
          {pending ? "Återkallar …" : "Bekräfta återkallelse"}
        </button>
      </form>
    </details>
  );
}
