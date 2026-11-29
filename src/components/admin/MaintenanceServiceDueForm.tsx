"use client";

import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";
import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";

import { preserveControlledForm } from "@/lib/preserve-controlled-form";

import { useActionState, useEffect, useRef, useState } from "react";
import { setMaintenanceServiceDueDateAction } from "@/app/admin/felanmalan/state-actions";
import { maintenanceDueLabel, maintenanceDueStateAt, type MaintenanceDueFormState, type MaintenanceDueState } from "@/lib/maintenance-staff-state";

export function MaintenanceServiceDueForm({ requestId, dueDate, dueState, version, closed }: { requestId: string; dueDate: string | null; dueState: MaintenanceDueState; version: number; closed: boolean }) {
  const [value, setValue] = useState(dueDate ?? "");
  const [saved, setSaved] = useState(dueDate ?? "");
  const [expectedVersion, setExpectedVersion] = useState(version);
  const [displayed, setDisplayed] = useState({ date: dueDate, state: dueState, version });
  const feedback = useRef<HTMLParagraphElement>(null);
  const [state, action, pending] = useActionState(async (previous: MaintenanceDueFormState, data: FormData): Promise<MaintenanceDueFormState> => {
    try {
      const result = await setMaintenanceServiceDueDateAction(previous, data);
      if (result.status === "success") {
        setExpectedVersion(result.serviceDueVersion);
        setSaved(result.serviceDueDate ?? "");
        setValue(result.serviceDueDate ?? "");
        setDisplayed(current => result.serviceDueVersion >= current.version
          ? { date: result.serviceDueDate, state: maintenanceDueStateAt(result.serviceDueDate, result.serviceDueToday, closed), version: result.serviceDueVersion }
          : current);
      }
      return result;
    } catch {
      return { status: "error", message: "Svaret från servern uteblev. Datumet finns kvar. Kontrollera anslutningen och försök igen." };
    }
  }, { status: "idle" });
  useEffect(() => { if (state.status === "error") feedback.current?.focus(); }, [state]);
  useEffect(() => {
    // A read-driven refresh may have been rendered before this form committed.
    // Never replace a confirmed receipt with an older server snapshot.
    setDisplayed(current => version >= current.version ? { date: dueDate, state: dueState, version } : current);
  }, [dueDate, dueState, version]);
  useEffect(() => {
    // Reading another message can refresh this page after a colleague's edit.
    // Adopt that saved version only while pristine; preserve an in-progress
    // intention and let the command report its explicit version conflict.
    if (!pending && value === saved && version > expectedVersion) {
      setExpectedVersion(version);
      setSaved(dueDate ?? "");
      setValue(dueDate ?? "");
    }
  }, [dueDate, version, expectedVersion, value, saved, pending]);
  return <form ref={preserveControlledForm} action={action} className="space-y-3" aria-busy={pending}>
    <UnsavedChangesGuard dirty={value !== saved} busy={pending} />
    <p className={`text-sm ${displayed.state === "overdue" && !closed ? "font-semibold text-red-800" : "text-stone-700"}`}>{maintenanceDueLabel(displayed.date, displayed.date && closed ? "closed" : displayed.state)}</p>
    <input type="hidden" name="requestId" value={requestId} /><input type="hidden" name="expectedVersion" value={expectedVersion} />
    {state.message && <p ref={feedback} tabIndex={-1} role={state.status === "error" ? "alert" : "status"} className={`rounded-lg p-3 text-sm ${state.status === "error" ? "bg-red-50 text-red-800" : "bg-brand-50 text-brand-800"}`}>{state.message}</p>}
    {state.status === "error" && <SessionRecoveryNotice message={state.message} />}
    <fieldset disabled={pending} className="space-y-3 disabled:opacity-70"><legend className="sr-only">Ärendets servicefrist</legend>
      <div><label htmlFor={`service-due-${requestId}`} className="label">Servicefrist – valfritt måldatum</label><input id={`service-due-${requestId}`} type="date" name="serviceDueDate" value={value} onChange={event => setValue(event.target.value)} className="input max-w-xs" /><p className="mt-1 text-sm text-stone-600">Ett kalenderdatum som personalen väljer. Fristen gäller hela dagen enligt svensk tid. Den ändrar inte bokning, prioritet eller ärendestatus.</p></div>
      <div className="flex flex-wrap gap-2"><button type="submit" className="btn-primary" disabled={value === saved || state.requiresReload}>{pending ? "Sparar …" : !value && saved ? "Bekräfta borttagning av servicefrist" : "Spara servicefrist"}</button>{value && <button type="button" className="btn-secondary" onClick={() => setValue("")}>Ta bort datum</button>}{value !== saved && <button type="button" className="btn-secondary" onClick={() => setValue(saved)}>Ångra</button>}</div>
    </fieldset>
    {state.requiresReload && <button type="button" className="btn-secondary" onClick={() => window.location.reload()}>Ladda om ärendet</button>}
  </form>;
}
