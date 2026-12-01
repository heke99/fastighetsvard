"use client";

import Link from "next/link";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { updateListingAction } from "@/app/admin/listing-edit-actions";
import { changeListingStatusAction, type AdminFormState } from "@/app/admin/actions";
import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";
import { hasPublishableAmount, listingPublicationBlockers } from "@/lib/listing-publication";

export interface ListingEditorValues {
  title: string; description: string; rent: string; price: string; category?: "RENTAL" | "COMMERCIAL"; featured?: "0" | "1";
  moveInDate: string; applicationDeadline: string; contactName: string; contactEmail: string; contactPhone: string;
}

export function ListingEditor({ id, slug, publicVisibility = "unknown", unitStatus, unitType, canChangeCategory = false, unitAmount, mediaCount = 0, updatedAt, status, category, values: initialValues, transitions }: {
  id: string; slug: string; publicVisibility?: "visible" | "hidden" | "unknown"; unitStatus?: string; unitType?: string; canChangeCategory?: boolean; unitAmount?: string | number | null; mediaCount?: number; updatedAt: string; status: string; category: string; values: ListingEditorValues;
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
  const effectiveCategory = values.category ?? category;
  const allowedCategory = unitType && ["COMMERCIAL","OFFICE","RETAIL","WAREHOUSE"].includes(unitType) ? "COMMERCIAL" : "RENTAL";
  function updateMetadata<K extends "category"|"featured">(name:K,value:ListingEditorValues[K]) { const next={...valuesRef.current,[name]:value};valuesRef.current=next;setValues(next);setConfirmed(false); }
  const missing = [values.title.trim().length < 3 && "Rubrik (minst 3 tecken)", values.description.trim().length < 10 && "Beskrivning (minst 10 tecken)", !hasPublishableAmount(effectiveCategory === "SALE" ? values.price : values.rent, unitAmount, effectiveCategory) && (effectiveCategory === "SALE" ? "Försäljningspris" : "Hyra")].filter(Boolean);
  const blockers = listingPublicationBlockers({deadline: values.applicationDeadline, unitStatus, category:effectiveCategory});
  const fieldError = (name: keyof ListingEditorValues) => result.fieldErrors?.[name]?.join(" ");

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
    for (const [key, value] of Object.entries(valuesRef.current)) if(value !== undefined) data.set(key, value);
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
      <input aria-invalid={fieldError(name) ? true : undefined} aria-describedby={fieldError(name) ? `listing-${id}-${name}-error` : undefined} name={name} type={type} required={required} value={values[name]} className="input"
        min={type === "number" ? "0.01" : undefined} step={type === "number" ? "0.01" : undefined}
        minLength={name === "title" ? 3 : undefined} maxLength={name === "title" ? 300 : name === "contactPhone" ? 40 : 200}
        onChange={event => { const next = { ...valuesRef.current, [name]: event.target.value }; valuesRef.current = next; setValues(next); setConfirmed(false); }} />
      {fieldError(name) && <p id={`listing-${id}-${name}-error`} className="text-sm text-red-800">{fieldError(name)}</p>}
    </label>;
  }

  return <section className="space-y-5" aria-label="Redigera annons">
    <UnsavedChangesGuard dirty={dirty} busy={saving || changingStatus} save={() => save(true)} />
    <form ref={form} className="space-y-4" onSubmit={event => { event.preventDefault(); void save(true); }} aria-busy={saving || changingStatus}>
      <fieldset disabled={changingStatus} className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="font-semibold">Annonsuppgifter</h3><p role="status" aria-live="polite" className="text-sm text-stone-600">{saving ? "Sparar …" : dirty ? "Osparade ändringar" : "Alla ändringar är sparade"}</p></div>
      <p className="text-sm text-stone-600">{status === "DRAFT" ? "Utkast sparas automatiskt när obligatoriska fält är ifyllda. Publicering görs manuellt." : "Spara dina ändringar när du är klar."} Fält markerade med * är obligatoriska.</p>
      {values.category !== undefined && <div><label className="label" htmlFor={`listing-${id}-category`}>Kategori</label>{canChangeCategory ? <select id={`listing-${id}-category`} className="input" value={effectiveCategory} onChange={event=>updateMetadata("category",event.target.value as "RENTAL"|"COMMERCIAL")}><option value="RENTAL" disabled={allowedCategory!=="RENTAL" && effectiveCategory!=="RENTAL"}>Uthyrning</option><option value="COMMERCIAL" disabled={allowedCategory!=="COMMERCIAL" && effectiveCategory!=="COMMERCIAL"}>Lokal</option></select>:<p className="text-sm">{effectiveCategory==="COMMERCIAL"?"Lokal":"Uthyrning"}</p>}<p className="mt-1 text-xs text-stone-600">Kategori kan rättas i ett opublicerat utkast utan pågående eller tidigare ärenden. Kategorin ska passa objektets typ.</p></div>}
      {values.featured !== undefined && <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={values.featured==="1"} onChange={event=>updateMetadata("featured",event.target.checked?"1":"0")} className="h-5 w-5"/>Visa som utvalt objekt på startsidan</label>}
      {field("title", "Rubrik", "text", true)}
      <label className="block"><span className="label">Beskrivning *</span><textarea name="description" aria-invalid={fieldError("description") ? true : undefined} aria-describedby={fieldError("description") ? `listing-${id}-description-error` : undefined} required rows={7} minLength={10} maxLength={10000} className="input" value={values.description} onChange={event => { const next = { ...valuesRef.current, description: event.target.value }; valuesRef.current = next; setValues(next); setConfirmed(false); }} />{fieldError("description") && <p id={`listing-${id}-description-error`} className="text-sm text-red-800">{fieldError("description")}</p>}</label>
      <div className="grid gap-4 sm:grid-cols-2">
        {effectiveCategory === "SALE" ? field("price", "Pris, kr (tomt = objektets pris)", "number") : field("rent", "Hyra, kr/mån (tomt = objektets hyra)", "number")}
        {field("moveInDate", "Tillträde", "date")}{field("applicationDeadline", "Sista ansökningsdag", "date")}
        {field("contactName", "Kontaktperson")}{field("contactEmail", "Kontaktmejl", "email")}{field("contactPhone", "Kontakttelefon", "tel")}
      </div>
      <button type="submit" disabled={saving || changingStatus || !dirty} className="btn-primary">{saving ? "Sparar …" : "Spara ändringar"}</button>
      </fieldset>
    </form>
    {result.message && <p role={result.status === "error" ? "alert" : "status"} className={`rounded-lg p-3 text-sm ${result.status === "error" ? "bg-red-50 text-red-800" : "bg-brand-50 text-brand-800"}`}>{result.message}</p>}
    <SessionRecoveryNotice message={result.message}/>
    {status === "PUBLISHED" && <p className="rounded-lg bg-brand-50 p-3 text-sm text-brand-900">Annonsens status är publicerad. Tillgänglighet och ansökningstid avgör om den visas publikt. <Link href={`/admin/annonser/${encodeURIComponent(id)}/forhandsvisning`} className="inline-flex min-h-11 items-center font-semibold underline">Kontrollera förhandsvisning</Link>{publicVisibility === "visible" ? <> · <Link href={`/annons/${encodeURIComponent(slug)}`} className="inline-flex min-h-11 items-center font-semibold underline">Öppna publik annons</Link></> : publicVisibility === "hidden" ? <span className="block font-medium text-amber-900">Annonsen visas inte i den publika katalogen just nu. Kontrollera objektets tillgänglighet och ansökningstid.</span> : <span className="block">Publik synlighet har inte kunnat bekräftas.</span>}</p>}
    {status === "SCHEDULED" && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Automatisk schemaläggning stöds inte. Granska annonsen och publicera manuellt när den ska bli tillgänglig.</p>}
    {transitions.length > 0 && <div className="space-y-3 border-t pt-4"><h3 className="font-semibold">Publicering och status</h3>
      {transitions.some(item => item.value === "PUBLISHED") && <div className="rounded-lg border border-stone-200 p-3 text-sm"><h4 className="font-semibold">Kontroll före publicering</h4>{missing.length ? <p className="mt-1 text-red-800">Fyll i: {missing.join(", ")}.</p> : <p className="mt-1 text-brand-800">Rubrik, beskrivning och belopp finns.</p>}{blockers.length > 0 && <ul className="mt-2 list-disc pl-5 text-red-800">{blockers.map(blocker => <li key={blocker}>{blocker}</li>)}</ul>}<p className="mt-2 text-stone-600">Systemet kontrollerar även reservationer och avtal när publiceringen genomförs. En aktiv hyresgäst kan påverka synligheten.</p>{mediaCount === 0 && <p className="mt-1 text-stone-600">Inga annonsbilder finns ännu. Lägg gärna till bilder före publicering.</p>}{!values.contactEmail && !values.contactPhone && <p className="mt-1 text-stone-600">Kontaktuppgifter saknas. Lägg gärna till e-post eller telefon.</p>}</div>}
      <p className="text-sm text-stone-600">Dina ändringar sparas före statusbytet. Kontrollera rubrik, belopp, bilder och kontaktuppgifter i förhandsvisningen.</p>
      {transitions.some(item => item.value === "PUBLISHED") && <label className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" disabled={changingStatus} className="mt-1 h-4 w-4" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />Jag har granskat annonsen och vill publicera den.</label>}
      <div className="flex flex-wrap gap-2">{transitions.map(item => <button type="button" key={item.value} className={item.value === "PUBLISHED" ? "btn-primary" : "btn-secondary"} disabled={saving || changingStatus || (item.value === "PUBLISHED" && (!confirmed || missing.length > 0 || blockers.length > 0))} onClick={() => { void transition(item.value); }}>{changingStatus ? "Uppdaterar …" : item.label}</button>)}</div>
    </div>}
  </section>;
}
