"use client";

import { formatStockholmDateTimeInput } from "@/lib/stockholm-time";
import { useActionState, useEffect, useRef, useState } from "react";
import type { AdminFormState } from "@/app/admin/actions";
import type { WorkOrderStatus } from "@/lib/database-types";
import { workOrderTransitions } from "@/lib/state-machines";
import { WORK_ORDER_ACTION_LABELS } from "@/lib/work-order-workspace";

const contractorStatuses: WorkOrderStatus[] = ["ACCEPTED", "REJECTED", "BOOKED", "IN_PROGRESS", "DONE"];

export function WorkOrderActions({ id, status, scheduledAt, supplierId, suppliers = [], action, contractor = false }: {
  scheduledAt?: string | null;
  id: string;
  status: WorkOrderStatus;
  supplierId?: string | null;
  suppliers?: { id: string; name: string }[];
  action: (state: AdminFormState, data: FormData) => Promise<AdminFormState>;
  contractor?: boolean;
}) {
  const transitions = (workOrderTransitions[status] ?? []).filter(next => !contractor || contractorStatuses.includes(next));
  const [next, setNext] = useState<WorkOrderStatus | "">(transitions[0] ?? "");
  const [values, setValues] = useState({ offeredSupplierId: supplierId ?? "", scheduledAt: formatStockholmDateTimeInput(scheduledAt) ?? "", timeReported: "", cost: "", materialsUsed: "", notes: "" });
  const [confirmed, setConfirmed] = useState(false);
  const feedback = useRef<HTMLDivElement>(null);
  const [state, formAction, pending] = useActionState(async (previous: AdminFormState, data: FormData): Promise<AdminFormState> => {
    try { return await action(previous, data); }
    catch { return { status: "error", message: "Arbetsordern kunde inte uppdateras. Dina uppgifter finns kvar. Kontrollera anslutningen och försök igen." }; }
  }, { status: "idle" } as AdminFormState);
  useEffect(() => { if (state.status === "error") feedback.current?.focus(); }, [state]);
  const change = (name: keyof typeof values, value: string) => setValues(current => ({ ...current, [name]: value }));
  if (!transitions.length) return <p className="text-sm text-stone-600">{status === "DONE" ? "Rapporten är inskickad och väntar på förvaltningens kontroll." : status === "APPROVED" ? "Arbetet är godkänt av förvaltningen." : "Det finns inga fler åtgärder för denna arbetsorder."}</p>;
  const destructive = next === "CANCELLED" || next === "REJECTED";
  return <form action={formAction} className="space-y-4" aria-busy={pending}>
    <input type="hidden" name="workOrderId" value={id} />
    <input type="hidden" name="expectedStatus" value={status} />
    {state.message && <div ref={feedback} tabIndex={-1} role={state.status === "error" ? "alert" : "status"} className={`rounded-lg p-3 text-sm ${state.status === "error" ? "bg-red-50 text-red-800" : "bg-brand-50 text-brand-800"}`}>{state.message}</div>}
    <fieldset disabled={pending} className="space-y-4 disabled:opacity-70">
      <legend className="sr-only">Uppdatera arbetsordern</legend>
      <div><label htmlFor={`next-${id}`} className="label">Nästa steg</label><select id={`next-${id}`} name="toStatus" value={next} onChange={event => { setNext(event.target.value as WorkOrderStatus); setConfirmed(false); }} className="input">{transitions.map(value => <option key={value} value={value}>{value === "BOOKED" && status === "BOOKED" ? "Boka om" : value === "IN_PROGRESS" && status === "DONE" ? "Begär fortsatt arbete" : WORK_ORDER_ACTION_LABELS[value]}</option>)}</select></div>
      {next === "OFFERED" && <div><label htmlFor={`supplier-${id}`} className="label">Entreprenör som ska få uppdraget</label><select id={`supplier-${id}`} name="offeredSupplierId" value={values.offeredSupplierId} onChange={event => change("offeredSupplierId", event.target.value)} required className="input"><option value="">Välj entreprenör</option>{suppliers.map(supplier => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></div>}
      {next === "BOOKED" && <div><label htmlFor={`scheduled-${id}`} className="label">Datum och tid (svensk tid)</label><input id={`scheduled-${id}`} name="scheduledAt" type="datetime-local" required className="input" value={values.scheduledAt} onChange={event => change("scheduledAt", event.target.value)} /><p className="mt-1 text-sm text-stone-600">Bekräfta tillträdet med hyresgästen innan du bokar.</p></div>}
      {next === "DONE" && <fieldset className="grid gap-3 rounded-lg border border-stone-200 p-4 sm:grid-cols-2"><legend className="px-1 font-semibold">Arbetsrapport</legend>
        <div><label htmlFor={`time-${id}`} className="label">Arbetad tid (timmar)</label><input id={`time-${id}`} name="timeReported" type="text" inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,2})?" required className="input" value={values.timeReported} onChange={event => change("timeReported", event.target.value)} /></div>
        <div><label htmlFor={`cost-${id}`} className="label">Kostnad (kr, valfritt)</label><input id={`cost-${id}`} name="cost" type="text" inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,2})?" className="input" value={values.cost} onChange={event => change("cost", event.target.value)} /></div>
        <div className="sm:col-span-2"><label htmlFor={`materials-${id}`} className="label">Material (valfritt)</label><textarea id={`materials-${id}`} name="materialsUsed" maxLength={4000} rows={2} className="input" value={values.materialsUsed} onChange={event => change("materialsUsed", event.target.value)} /></div>
        <div className="sm:col-span-2"><label htmlFor={`notes-${id}`} className="label">Utfört arbete och kvarstående åtgärder</label><textarea id={`notes-${id}`} name="notes" maxLength={4000} rows={3} className="input" value={values.notes} onChange={event => change("notes", event.target.value)} /><p className="mt-1 text-sm text-stone-600">Rapporten blir synlig för förvaltningen. Ärendet avslutas först efter dess bedömning.</p></div>
      </fieldset>}
      {destructive && <label className="flex min-h-11 items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} required className="mt-1 h-5 w-5" />Jag bekräftar att jag vill {next === "CANCELLED" ? "avbryta arbetsordern" : "avvisa uppdraget"}.</label>}
      <button type="submit" disabled={!next || (destructive && !confirmed)} className="btn-primary w-full sm:w-auto">{pending ? "Sparar …" : next === "BOOKED" && status === "BOOKED" ? "Boka om" : next ? WORK_ORDER_ACTION_LABELS[next] : "Spara"}</button>
    </fieldset>
  </form>;
}
