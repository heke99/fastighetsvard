"use client";

import { useActionState, useState } from "react";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";
import { withdrawApplicationAction, type OfferFormState } from "../actions";

const initialState: OfferFormState = { status: "idle" };

export type WithdrawalViewing = { id: string; version: number; status: "BOOKED" | "WAITLISTED"; startsAt: string };

export function WithdrawApplicationForm({ applicationId, viewings = [], initialOperationId }: {
  applicationId: string;
  viewings?: WithdrawalViewing[];
  initialOperationId: string;
}) {
  const [operationId] = useState(initialOperationId);
  const [state, action, pending] = useActionState(async (previous: OfferFormState, form: FormData): Promise<OfferFormState> => {
    try { return await withdrawApplicationAction(previous, form); }
    catch { return { status: "error", message: "Återkallelsen kunde inte bekräftas. Försök igen eller kontrollera ansökans status." }; }
  }, initialState);
  if (state.status === "success") return <p role="status" className="rounded-lg bg-brand-50 p-3 text-sm text-brand-800">{state.message}</p>;
  return (
    <details className="card p-5">
      <summary className="min-h-11 cursor-pointer py-2 font-semibold">Återkalla ansökan</summary>
      <form ref={preserveControlledForm} action={action} className="mt-3 space-y-3" aria-busy={pending}>
        <input type="hidden" name="applicationId" value={applicationId} />
        <p className="text-sm text-stone-600">Ansökan stängs och visas som återkallad i din historik.</p>
        <input type="hidden" name="operationId" value={operationId} />
        {viewings.length > 0 && <p>Välj vad som ska hända med varje visning. En behållen plats blir fristående från ansökan. Dina övriga visningar påverkas inte.</p>}
        {viewings.map(({ id, status, version, startsAt }) =>
          <fieldset key={id} disabled={pending} className="min-w-0 border-t pt-2">
            <legend className="font-medium">{status === "BOOKED" ? "Bokad plats" : "Köplats"} · {formatViewingDateTime(startsAt)}</legend>
            <input type="hidden" name="viewing" value={JSON.stringify({ id, status, version })} />
            <label className="flex min-h-11 items-center gap-2">
              <input required type="radio" name={`choice-${id}`} value="keep" />
              {status === "BOOKED" ? "Behåll bokningen" : "Behåll köplatsen"}
            </label>
            <label className="flex min-h-11 items-center gap-2">
              <input required type="radio" name={`choice-${id}`} value="cancel" />
              {status === "BOOKED" ? "Avboka visningen" : "Lämna kön"}
            </label>
          </fieldset>)}
        {state.status === "error" && <p role="alert" className="form-error">{state.message}</p>}
        <button className="btn-secondary" type="submit" disabled={pending}>
          {pending ? "Återkallar …" : "Bekräfta återkallelse"}
        </button>
      </form>
    </details>
  );
}
