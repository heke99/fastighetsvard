"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { updateListingAction } from "@/app/admin/listing-edit-actions";
import { changeListingStatusAction, type AdminFormState } from "@/app/admin/actions";
import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";

export interface ListingEditorValues {
  title: string; description: string; rent: string; price: string;
  moveInDate: string; applicationDeadline: string; contactName: string; contactEmail: string; contactPhone: string;
}

export function ListingEditor({ id, updatedAt, status, category, values: initialValues, transitions }: {
  id: string; updatedAt: string; status: string; category: string; values: ListingEditorValues;
  transitions: { value: string; label: string }[];
}) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState(initialValues);
  const valuesRef = useRef(values);
  const version = useRef(updatedAt);
  const [saved, setSaved] = useState(JSON.stringify(initialValues));
  const savedRef = useRef(saved);
  const attempted = useRef("");
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [changingStatus, setChangingStatus] = useState(false);
  const [result, setResult] = useState<AdminFormState>({ status: "idle" });
  const [confirmed, setConfirmed] = useState(false);
  const dirty = JSON.stringify(values) !== saved;

  useEffect(() => {
    if (!savingRef.current && JSON.stringify(valuesRef.current) === savedRef.current) {
      valuesRef.current = initialValues;
      version.current = updatedAt;
      savedRef.current = JSON.stringify(initialValues);
      setValues(initialValues);
      setSaved(savedRef.current);
    }
  }, [updatedAt]); // A server refresh must never replace unsaved keystrokes.

  const save = useCallback(async (manual = false): Promise<boolean> => {
    if (savingRef.current) return false;
    const snapshot = JSON.stringify(valuesRef.current);
    if (snapshot === savedRef.current) return true;
    if (!form.current?.checkValidity()) {
      if (manual) form.current?.reportValidity();
      return false;
    }
    attempted.current = snapshot;
    savingRef.current = true;
    setSaving(true);
    const data = new FormData();
    data.set("id", id);
    data.set("expectedUpdatedAt", version.current);
    for (const [key, value] of Object.entries(valuesRef.current)) data.set(key, value);
    try {
      const response = await updateListingAction({ status: "idle" }, data);
      setResult(response);
      if (response.status !== "success" || typeof response.data?.updatedAt !== "string") return false;
      version.current = response.data.updatedAt;
      savedRef.current = snapshot;
      setSaved(snapshot);
      return true;
    } catch {
      setResult({ status: "error", message: "Ändringarna kunde inte sparas. Texten finns kvar här. Kontrollera anslutningen och försök igen." });
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [id]);

  useEffect(() => {
    const snapshot = JSON.stringify(values);
    if (status !== "DRAFT" || !dirty || saving || snapshot === attempted.current) return;
    const timeout = window.setTimeout(() => { void save(); }, 1200);
    return () => window.clearTimeout(timeout);
  }, [values, dirty, saving, status, save]);

  async function transition(toStatus: string) {
    if (changingStatus || savingRef.current) return;
    setChangingStatus(true);
    const data = new FormData();
    data.set("listingId", id); data.set("expectedStatus", status); data.set("toStatus", toStatus);
    try {
      if (!await save(true)) return;
      const response = await changeListingStatusAction({ status: "idle" }, data);
      setResult(response);
      if (response.status === "success") { setConfirmed(false); router.refresh(); }
    } catch {
      setResult({ status: "error", message: "Statusen kunde inte uppdateras. Kontrollera aktuell status innan du försöker igen." });
    } finally { setChangingStatus(false); }
  }

  function field(name: keyof ListingEditorValues, label: string, type = "text", required = false) {
    return <label className="block" key={name}><span className="label">{label}{required ? " *" : ""}</span>
      <input name={name} type={type} required={required} value={values[name]} className="input"
        min={type === "number" ? "0.01" : undefined} step={type === "number" ? "0.01" : undefined}
        maxLength={name === "title" ? 300 : name === "contactPhone" ? 40 : 200}
        onChange={event => { const next = { ...valuesRef.current, [name]: event.target.value }; valuesRef.current = next; setValues(next); setConfirmed(false); }} />
    </label>;
  }

  return <section className="space-y-5" aria-label="Redigera annons">
    <UnsavedChangesGuard dirty={dirty} busy={saving || changingStatus} save={() => save(true)} />
    <form ref={form} className="space-y-4" onSubmit={event => { event.preventDefault(); void save(true); }} aria-busy={saving || changingStatus}>
      <fieldset disabled={changingStatus} className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="font-semibold">Annonsuppgifter</h3><p role="status" aria-live="polite" className="text-sm text-stone-600">{saving ? "Sparar …" : dirty ? "Osparade ändringar" : "Alla ändringar är sparade"}</p></div>
      <p className="text-sm text-stone-600">{status === "DRAFT" ? "Utkast sparas automatiskt när obligatoriska fält är ifyllda. Publicering görs manuellt." : "Spara dina ändringar när du är klar."} Fält markerade med * är obligatoriska.</p>
      {field("title", "Rubrik", "text", true)}
      <label className="block"><span className="label">Beskrivning *</span><textarea name="description" required rows={7} maxLength={10000} className="input" value={values.description} onChange={event => { const next = { ...valuesRef.current, description: event.target.value }; valuesRef.current = next; setValues(next); setConfirmed(false); }} /></label>
      <div className="grid gap-4 sm:grid-cols-2">
        {category === "SALE" ? field("price", "Pris, kr (tomt = objektets pris)", "number") : field("rent", "Hyra, kr/mån (tomt = objektets hyra)", "number")}
        {field("moveInDate", "Tillträde", "date")}{field("applicationDeadline", "Sista ansökningsdag", "date")}
        {field("contactName", "Kontaktperson")}{field("contactEmail", "Kontaktmejl", "email")}{field("contactPhone", "Kontakttelefon", "tel")}
      </div>
      <button type="submit" disabled={saving || changingStatus || !dirty} className="btn-primary">{saving ? "Sparar …" : "Spara ändringar"}</button>
      </fieldset>
    </form>
    {result.message && <p role={result.status === "error" ? "alert" : "status"} className={`rounded-lg p-3 text-sm ${result.status === "error" ? "bg-red-50 text-red-800" : "bg-brand-50 text-brand-800"}`}>{result.message}</p>}
    {transitions.length > 0 && <div className="space-y-3 border-t pt-4"><h3 className="font-semibold">Publicering och status</h3>
      <p className="text-sm text-stone-600">Dina ändringar sparas före statusbytet. Kontrollera rubrik, belopp, bilder och kontaktuppgifter i förhandsvisningen.</p>
      {transitions.some(item => item.value === "PUBLISHED") && <label className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" disabled={changingStatus} className="mt-1 h-4 w-4" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />Jag har granskat annonsen och vill publicera den.</label>}
      <div className="flex flex-wrap gap-2">{transitions.map(item => <button type="button" key={item.value} className={item.value === "PUBLISHED" ? "btn-primary" : "btn-secondary"} disabled={saving || changingStatus || (item.value === "PUBLISHED" && !confirmed)} onClick={() => { void transition(item.value); }}>{changingStatus ? "Uppdaterar …" : item.label}</button>)}</div>
    </div>}
  </section>;
}
