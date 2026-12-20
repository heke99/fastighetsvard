"use client";

import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";

import { preserveControlledForm } from "@/lib/preserve-controlled-form";

import { formatStockholmDateTimeInput } from "@/lib/stockholm-time";
import { useActionState, useEffect, useRef, useState } from "react";
import type { AdminFormState } from "@/app/admin/actions";
import type { WorkOrderStatus } from "@/lib/database-types";
import { workOrderTransitions } from "@/lib/state-machines";
import { WORK_ORDER_ACTION_LABELS } from "@/lib/work-order-workspace";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";

const contractorStatuses: WorkOrderStatus[] = ["ACCEPTED", "REJECTED", "BOOKED", "IN_PROGRESS", "DONE"];

export type SavedWorkReport = {
  timeReported?: number | string | null;
  cost?: number | string | null;
  materialsUsed?: string | null;
  notes?: string | null;
};

export function WorkOrderActions({ id, status, scheduledAt, reviewVersion, supplierId, suppliers = [], action, contractor = false, report, invoiceReferenceMissing = false }: {
  scheduledAt?: string | null;
  reviewVersion?: number;
  id: string;
  status: WorkOrderStatus;
  supplierId?: string | null;
  suppliers?: { id: string; name: string }[];
  action: (state: AdminFormState, data: FormData) => Promise<AdminFormState>;
  contractor?: boolean;
  report?: SavedWorkReport;
  invoiceReferenceMissing?: boolean;
}) {
  const transitions = status === "INVOICED" && invoiceReferenceMissing && !contractor
    ? ["INVOICED" as const] : (workOrderTransitions[status] ?? []).filter(next => !contractor || contractorStatuses.includes(next));
  const [next, setNext] = useState<WorkOrderStatus | "">(transitions[0] ?? "");
  const [values, setValues] = useState({ offeredSupplierId: supplierId ?? "", scheduledAt: formatStockholmDateTimeInput(scheduledAt) ?? "", timeReported: String(report?.timeReported ?? ""), cost: String(report?.cost ?? ""), materialsUsed: report?.materialsUsed ?? "", notes: report?.notes ?? "" });
  const [confirmed, setConfirmed] = useState(false);
  const [reportConfirmed, setReportConfirmed] = useState(false);
  const [dirty, setDirty] = useState(false);
  const feedback = useRef<HTMLDivElement>(null);
  const [state, formAction, pending] = useActionState(async (previous: AdminFormState, data: FormData): Promise<AdminFormState> => {
    try { const result = await action(previous, data); if (result.status === "success") setDirty(false); return result; }
    catch { return { status: "error", message: "Uppdateringen kunde inte bekräftas. Dina uppgifter finns kvar. Kontrollera arbetsorderns aktuella status innan du skickar igen." }; }
  }, { status: "idle" } as AdminFormState);
  useEffect(() => { if (state.status === "error") feedback.current?.focus(); }, [state]);
  const change = (name: keyof typeof values, value: string) => { setValues(current => ({ ...current, [name]: value })); setReportConfirmed(false); };
  const clearReportField = (field: "cost" | "materialsUsed" | "notes") => {
    change(field, "");
    setDirty(true);
  };
  const receivedReport = "Arbetsrapporten är mottagen. Den sparade rapporten visas ovan och väntar på förvaltningens kontroll.";
  if (!transitions.length) return <p role="status" className="rounded-lg bg-brand-50 p-3 text-sm text-brand-900">{status === "DONE" ? receivedReport : status === "APPROVED" ? "Arbetet är godkänt av förvaltningen." : "Det finns inga fler åtgärder för denna arbetsorder."}</p>;
  const invoiceLabel = status === "INVOICED" && invoiceReferenceMissing ? "Registrera saknat fakturaunderlag" : WORK_ORDER_ACTION_LABELS.INVOICED;
  const actionLabel = (value: WorkOrderStatus) => {
    if (value === "BOOKED" && status === "BOOKED") return "Boka om";
    if (value === "IN_PROGRESS" && status === "DONE") return "Begär fortsatt arbete";
    return value === "INVOICED" ? invoiceLabel : WORK_ORDER_ACTION_LABELS[value];
  };
  const destructive = next === "CANCELLED" || next === "REJECTED";
  return <form ref={preserveControlledForm} onInputCapture={() => setDirty(true)} onChangeCapture={() => setDirty(true)} action={formAction} className="space-y-4" aria-busy={pending}>
    <UnsavedChangesGuard dirty={dirty} busy={pending} />
    {status === "DONE" && <p role="status" className="rounded-lg bg-brand-50 p-3 text-sm text-brand-900">{receivedReport}</p>}
    <input type="hidden" name="workOrderId" value={id} />
    <input type="hidden" name="expectedStatus" value={status} />
    <input type="hidden" name="expectedReviewVersion" value={reviewVersion ?? ""} />
    <input type="hidden" name="expectedScheduledAt" value={scheduledAt ?? ""} />
    {state.message && <div ref={feedback} tabIndex={-1} role={state.status === "error" ? "alert" : "status"} className={`rounded-lg p-3 text-sm ${state.status === "error" ? "bg-red-50 text-red-800" : "bg-brand-50 text-brand-800"}`}>{state.message}</div>}
    {state.status === "error" && <SessionRecoveryNotice message={state.message} />}
    {state.status === "error" && (status === "BOOKED" || status === "DONE") && (
      <button type="button" className="btn-secondary" onClick={() => window.location.reload()}>
        {status === "DONE" ? "Hämta aktuell arbetsrapport" : "Hämta aktuell bokning"}
      </button>
    )}
    <fieldset disabled={pending} className="space-y-4 disabled:opacity-70">
      <legend className="sr-only">Uppdatera arbetsordern</legend>
      <div><label htmlFor={`next-${id}`} className="label">Nästa steg</label><select id={`next-${id}`} name="toStatus" value={next} onChange={event => { setNext(event.target.value as WorkOrderStatus); setConfirmed(false); setReportConfirmed(false); }} className="input">{transitions.map(value => <option key={value} value={value}>{actionLabel(value)}</option>)}</select></div>
      {next === "OFFERED" && <div><label htmlFor={`supplier-${id}`} className="label">Entreprenör som ska få uppdraget</label><select id={`supplier-${id}`} name="offeredSupplierId" value={values.offeredSupplierId} onChange={event => change("offeredSupplierId", event.target.value)} required className="input"><option value="">Välj entreprenör</option>{suppliers.map(supplier => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></div>}
      {next === "BOOKED" && <div><label htmlFor={`scheduled-${id}`} className="label">Datum och tid (svensk tid)</label><input id={`scheduled-${id}`} name="scheduledAt" type="datetime-local" required className="input" value={values.scheduledAt} onChange={event => change("scheduledAt", event.target.value)} /><p className="mt-1 text-sm text-stone-600">Bekräfta tillträdet med hyresgästen innan du bokar.</p></div>}
      {next === "DONE" && <fieldset className="grid gap-3 rounded-lg border border-stone-200 p-4 sm:grid-cols-2"><legend className="px-1 font-semibold">Arbetsrapport</legend>
        <div><label htmlFor={`time-${id}`} className="label">Arbetad tid (timmar)</label><input id={`time-${id}`} name="timeReported" type="text" inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,2})?" required className="input" value={values.timeReported} onChange={event => change("timeReported", event.target.value)} /></div>
        <div><label htmlFor={`cost-${id}`} className="label">Kostnad (kr, valfritt)</label><input id={`cost-${id}`} name="cost" type="text" inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,2})?" className="input" value={values.cost} onChange={event => change("cost", event.target.value)} />{values.cost && <button type="button" className="mt-1 min-h-11 underline" onClick={() => clearReportField("cost")}>Rensa kostnaden</button>}</div>
        <div className="sm:col-span-2"><label htmlFor={`materials-${id}`} className="label">Material (valfritt)</label><textarea id={`materials-${id}`} name="materialsUsed" maxLength={4000} rows={2} className="input" value={values.materialsUsed} onChange={event => change("materialsUsed", event.target.value)} />{values.materialsUsed && <button type="button" className="mt-1 min-h-11 underline" onClick={() => clearReportField("materialsUsed")}>Rensa materialet</button>}</div>
        <div className="sm:col-span-2"><label htmlFor={`notes-${id}`} className="label">Utfört arbete och kvarstående åtgärder</label><textarea id={`notes-${id}`} name="notes" maxLength={4000} rows={3} className="input" value={values.notes} onChange={event => change("notes", event.target.value)} />{values.notes && <button type="button" className="mt-1 min-h-11 underline" onClick={() => clearReportField("notes")}>Rensa beskrivningen</button>}<p className="mt-1 text-sm text-stone-600">Använd Rensa för att ta bort ett tidigare värde. Rapporten blir synlig för förvaltningen. Ärendet avslutas först efter dess bedömning.</p></div>
      </fieldset>}
      {next === "DONE" && <section className="space-y-3 rounded-lg bg-stone-50 p-4" aria-labelledby={`report-review-${id}`}><h3 id={`report-review-${id}`} className="font-semibold">Granska före färdigrapportering</h3><dl className="grid gap-3 text-sm sm:grid-cols-2"><div><dt className="font-medium">Arbetad tid</dt><dd>{values.timeReported ? `${values.timeReported} timmar` : "Fyll i arbetad tid ovan"}</dd></div><div><dt className="font-medium">Kostnad</dt><dd>{values.cost ? `${values.cost} kr` : "Ingen kostnad angiven"}</dd></div><div><dt className="font-medium">Material</dt><dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">{values.materialsUsed.trim() || "Inget material angivet"}</dd></div><div><dt className="font-medium">Utfört arbete</dt><dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">{values.notes.trim() || "Ingen beskrivning angiven"}</dd></div></dl><label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name="confirmReport" value="yes" required checked={reportConfirmed} onChange={event => setReportConfirmed(event.target.checked)} className="mt-1 h-5 w-5 shrink-0" /><span>Jag har granskat rapporten och vill lämna den till förvaltningen.</span></label></section>}
      {next === "INVOICED" && <div><label htmlFor={`invoice-${id}`} className="label">Leverantörsfakturans referens</label><input id={`invoice-${id}`} name="invoiceReference" className="input" required maxLength={120} /></div>}
      {destructive && <label className="flex min-h-11 items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} required className="mt-1 h-5 w-5" />Jag bekräftar att jag vill {next === "CANCELLED" ? "avbryta arbetsordern" : "avvisa uppdraget"}.</label>}
      <button type="submit" disabled={!next || (destructive && !confirmed) || (next === "DONE" && !reportConfirmed)} className="btn-primary w-full sm:w-auto">{pending ? "Sparar …" : next ? actionLabel(next) : "Spara"}</button>
    </fieldset>
  </form>;
}
