"use client";

import Link from "next/link";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { updateListingAction } from "@/app/admin/listing-edit-actions";
import { changeListingStatusAction, type AdminFormState } from "@/app/admin/actions";
import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";
import { hasPublishableAmount } from "@/lib/listing-publication";

export interface ListingEditorValues {
  title: string; description: string; rent: string; price: string;
  moveInDate: string; applicationDeadline: string; contactName: string; contactEmail: string; contactPhone: string;
}

interface ListingStatusAttempt {
  operationId: string;
  expectedStatus: string;
  toStatus: string;
  expectedUpdatedAt: string;
  expectedMediaRevision?: string;
}

const unconfirmedStatusMessage = "Annonsens statusändring kunde inte bekräftas. Försök bekräfta samma ändring igen.";

function readStatusAttempt(key: string): ListingStatusAttempt | null {
  try {
    const attempt = JSON.parse(window.sessionStorage.getItem(key) ?? "null");
    if (attempt && typeof attempt.operationId === "string" && typeof attempt.expectedStatus === "string"
      && typeof attempt.toStatus === "string" && typeof attempt.expectedUpdatedAt === "string"
      && (attempt.expectedMediaRevision === undefined || typeof attempt.expectedMediaRevision === "string")) return attempt;
  } catch {
    // The editor can still retry in memory when session storage is unavailable.
  }
  return null;
}

export function ListingEditor({ id, slug, publicationReadiness, unitAmount, coverUrl, mediaCount = 0, updatedAt, status, category, values: initialValues, transitions }: {
  id: string; slug: string; publicationReadiness?: { updatedAt: string; mediaRevision?: string; blockers: string[]; visibleFrom: string | null; visible: boolean } | null; unitAmount?: string | number | null; coverUrl?: string; mediaCount?: number; updatedAt: string; status: string; category: string; values: ListingEditorValues;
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
  const changingStatusRef = useRef(false);
  const [changingStatus, setChangingStatus] = useState(false);
  const [pendingStatus, setPendingStatus] = useState<ListingStatusAttempt | null>(null);
  const statusStorageKey = `faddebo:listing-status:${id}`;
  const [result, setResult] = useState<AdminFormState>({ status: "idle" });
  const [reviewedMediaRevision, setReviewedMediaRevision] = useState<string | null>(null);
  const dirty = JSON.stringify(values) !== saved;
  const missing = [values.title.trim().length < 3 && "Rubrik (minst 3 tecken)", values.description.trim().length < 10 && "Beskrivning (minst 10 tecken)", !hasPublishableAmount(category === "SALE" ? values.price : values.rent, unitAmount, category) && (category === "SALE" ? "Försäljningspris" : "Hyra")].filter(Boolean);
  const readiness = !dirty && publicationReadiness?.updatedAt === version.current ? publicationReadiness : null;
  const confirmed = reviewedMediaRevision !== null && reviewedMediaRevision === readiness?.mediaRevision;
  const blockers = readiness?.blockers ?? [];
  const visibleFrom = readiness?.visibleFrom
    ? new Intl.DateTimeFormat("sv-SE", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Stockholm" })
      .format(new Date(readiness.visibleFrom.endsWith("Z") ? readiness.visibleFrom : readiness.visibleFrom + "Z"))
    : null;
  const fieldError = (name: keyof ListingEditorValues) => result.fieldErrors?.[name]?.join(" ");

  useEffect(() => {
    setPendingStatus(readStatusAttempt(statusStorageKey));
  }, [statusStorageKey]);

  function rememberStatusAttempt(attempt: ListingStatusAttempt | null) {
    setPendingStatus(attempt);
    try {
      if (attempt) window.sessionStorage.setItem(statusStorageKey, JSON.stringify(attempt));
      else window.sessionStorage.removeItem(statusStorageKey);
    } catch {
      // Session storage is optional for recovery in an open editor.
    }
  }

  useEffect(() => {
    if (!savingRef.current && JSON.stringify(valuesRef.current) === savedRef.current) {
      valuesRef.current = initialValues;
      version.current = updatedAt;
      savedRef.current = JSON.stringify(initialValues);
      setValues(initialValues);
      setSaved(savedRef.current);
      setReviewedMediaRevision(null);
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
      router.refresh();
      return true;
    } catch {
      setResult({ status: "error", message: "Ändringarna kunde inte sparas. Texten finns kvar här. Kontrollera anslutningen och försök igen." });
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [id, router]);

  useEffect(() => {
    const snapshot = JSON.stringify(values);
    if (status !== "DRAFT" || !dirty || saving || snapshot === attempted.current) return;
    const timeout = window.setTimeout(() => { void save(); }, 1200);
    return () => window.clearTimeout(timeout);
  }, [values, dirty, saving, status, save]);

  async function transition(toStatus?: string) {
    if (changingStatusRef.current || savingRef.current) return;
    let request = pendingStatus;
    if (!request && (!toStatus || (toStatus === "PUBLISHED" && !confirmed))) return;
    changingStatusRef.current = true;
    setChangingStatus(true);
    try {
      if (!request) {
        if (!toStatus || !await save(true)) return;
        request = {
          operationId: crypto.randomUUID(),
          expectedStatus: status,
          toStatus,
          expectedUpdatedAt: version.current,
          expectedMediaRevision: toStatus === "PUBLISHED" ? reviewedMediaRevision ?? undefined : undefined,
        };
        rememberStatusAttempt(request);
      }
      const data = new FormData();
      data.set("listingId", id);
      for (const [key, value] of Object.entries(request)) {
        if (value !== undefined) data.set(key, value);
      }
      const response = await changeListingStatusAction({ status: "idle" }, data);
      setResult(response);
      if (response.data?.retrySameRequest !== true) {
        rememberStatusAttempt(null);
        setReviewedMediaRevision(null);
        router.refresh();
      }
    } catch {
      setResult({ status: "error", message: request ? unconfirmedStatusMessage : "Statusändringen kunde inte förberedas. Försök igen." });
    } finally {
      changingStatusRef.current = false;
      setChangingStatus(false);
    }
  }

  function field(name: keyof ListingEditorValues, label: string, type = "text", required = false) {
    return <label className="block" key={name}><span className="label">{label}{required ? " *" : ""}</span>
      <input aria-invalid={fieldError(name) ? true : undefined} aria-describedby={fieldError(name) ? `listing-${id}-${name}-error` : undefined} name={name} type={type} required={required} value={values[name]} className="input"
        min={type === "number" ? "0.01" : undefined} step={type === "number" ? "0.01" : undefined}
        minLength={name === "title" ? 3 : undefined} maxLength={name === "title" ? 300 : name === "contactPhone" ? 40 : 200}
        onChange={event => { const next = { ...valuesRef.current, [name]: event.target.value }; valuesRef.current = next; setValues(next); setReviewedMediaRevision(null); }} />
      {fieldError(name) && <p id={`listing-${id}-${name}-error`} className="text-sm text-red-800">{fieldError(name)}</p>}
    </label>;
  }

  return <section className="space-y-5" aria-label="Redigera annons">
    <UnsavedChangesGuard dirty={dirty} busy={saving || changingStatus} save={() => save(true)} />
    <form ref={form} className="space-y-4" onSubmit={event => { event.preventDefault(); void save(true); }} aria-busy={saving || changingStatus}>
      <fieldset disabled={changingStatus} className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="font-semibold">Annonsuppgifter</h3><p role="status" aria-live="polite" className="text-sm text-stone-600">{saving ? "Sparar …" : dirty ? "Osparade ändringar" : "Alla ändringar är sparade"}</p></div>
      <p className="text-sm text-stone-600">{status === "DRAFT" ? "Utkast sparas automatiskt när obligatoriska fält är ifyllda. Publicering görs manuellt." : "Spara dina ändringar när du är klar."} Fält markerade med * är obligatoriska.</p>
      {field("title", "Rubrik", "text", true)}
      <label className="block"><span className="label">Beskrivning *</span><textarea name="description" aria-invalid={fieldError("description") ? true : undefined} aria-describedby={fieldError("description") ? `listing-${id}-description-error` : undefined} required rows={7} minLength={10} maxLength={10000} className="input" value={values.description} onChange={event => { const next = { ...valuesRef.current, description: event.target.value }; valuesRef.current = next; setValues(next); setReviewedMediaRevision(null); }} />{fieldError("description") && <p id={`listing-${id}-description-error`} className="text-sm text-red-800">{fieldError("description")}</p>}</label>
      <div className="grid gap-4 sm:grid-cols-2">
        {category === "SALE" ? field("price", "Pris, kr (tomt = objektets pris)", "number") : field("rent", "Hyra, kr/mån (tomt = objektets hyra)", "number")}
        {field("moveInDate", "Tillträde", "date")}{field("applicationDeadline", "Sista ansökningsdag", "date")}
        {field("contactName", "Kontaktperson")}{field("contactEmail", "Kontaktmejl", "email")}{field("contactPhone", "Kontakttelefon", "tel")}
      </div>
      <button type="submit" disabled={saving || changingStatus || !dirty} className="btn-primary">{saving ? "Sparar …" : "Spara ändringar"}</button>
      </fieldset>
    </form>
    {result.message && <p role={result.status === "error" ? "alert" : "status"} className={`rounded-lg p-3 text-sm ${result.status === "error" ? "bg-red-50 text-red-800" : "bg-brand-50 text-brand-800"}`}>{result.message}</p>}
    <SessionRecoveryNotice message={result.message}/>
    {status === "PUBLISHED" && <p className="rounded-lg bg-brand-50 p-3 text-sm text-brand-900">
      <Link href={`/admin/annonser/${encodeURIComponent(id)}/forhandsvisning`} className="inline-flex min-h-11 items-center font-semibold underline">Kontrollera förhandsvisning</Link>
      {readiness?.visible && <> · <Link href={`/annons/${encodeURIComponent(slug)}`} className="inline-flex min-h-11 items-center font-semibold underline">Öppna publik annons</Link></>}
      {!readiness && <span className="block">Publik synlighet har inte kunnat bekräftas.</span>}
    </p>}
    {visibleFrom && blockers.length === 0 && <p role="status" className="text-sm text-brand-900">Planerad publik synlighet från {visibleFrom}.</p>}
    {status === "PUBLISHED" && blockers.length > 0 && <ul className="list-disc pl-5 text-sm text-red-800">
      {blockers.map(blocker => <li key={blocker}>{blocker}</li>)}
    </ul>}
    {status === "SCHEDULED" && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Automatisk schemaläggning stöds inte. Granska annonsen och publicera manuellt när den ska bli tillgänglig.</p>}
    {pendingStatus && <div className="space-y-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
      {!result.message && <p role="status">{unconfirmedStatusMessage}</p>}
      <button type="button" className="btn-secondary" disabled={saving || changingStatus} onClick={() => { void transition(); }}>
        {changingStatus ? "Bekräftar …" : "Försök bekräfta statusändringen igen"}
      </button>
    </div>}
    {!pendingStatus && transitions.length > 0 && <div className="space-y-3 border-t pt-4"><h3 className="font-semibold">Publicering och status</h3>
      {transitions.some(item => item.value === "PUBLISHED") && <div className="rounded-lg border border-stone-200 p-3 text-sm"><h4 className="font-semibold">Kontroll före publicering</h4>{missing.length ? <p className="mt-1 text-red-800">Fyll i: {missing.join(", ")}.</p> : <p className="mt-1 text-brand-800">Rubrik, beskrivning och belopp finns.</p>}{blockers.length > 0 && <ul className="mt-2 list-disc pl-5 text-red-800">{blockers.map(blocker => <li key={blocker}>{blocker}</li>)}</ul>}{mediaCount === 0 && <p className="mt-1 text-stone-600">Inga annonsbilder finns ännu. Lägg gärna till bilder före publicering.</p>}{!values.contactEmail && !values.contactPhone && <p className="mt-1 text-stone-600">Kontaktuppgifter saknas. Lägg gärna till e-post eller telefon.</p>}</div>}
      <p className="text-sm text-stone-600">Dina ändringar sparas före statusbytet. Kontrollera rubrik, belopp, bilder och kontaktuppgifter i förhandsvisningen.</p>
      {transitions.some(item => item.value === "PUBLISHED") && !dirty && !saving && !readiness?.mediaRevision
        && <p role="status" className="text-sm text-stone-600">Bildunderlaget kunde inte bekräftas. Ladda om sidan innan du publicerar.</p>}
      {coverUrl && transitions.some(item => item.value === "PUBLISHED") && <figure className="space-y-1">
        <img src={coverUrl} alt="Aktuellt omslag för publicering" className="max-h-44 max-w-full rounded-lg object-contain" />
        <figcaption className="text-sm">Aktuellt omslag. Byt omslag under bildhantering om en annan bild ska visas först.</figcaption>
      </figure>}
      {transitions.some(item => item.value === "PUBLISHED") && <label className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" disabled={changingStatus || !readiness?.mediaRevision} className="mt-1 h-4 w-4" checked={confirmed} onChange={event => setReviewedMediaRevision(event.target.checked ? readiness?.mediaRevision ?? null : null)} />Jag har granskat annonsen och vill publicera den.{coverUrl && " Jag godkänner bilden ovan som omslag."}</label>}
      <div className="flex flex-wrap gap-2">{transitions.map(item => <button type="button" key={item.value} className={item.value === "PUBLISHED" ? "btn-primary" : "btn-secondary"} disabled={saving || changingStatus || (item.value === "PUBLISHED" && (!confirmed || missing.length > 0 || blockers.length > 0))} onClick={() => { void transition(item.value); }}>{changingStatus ? "Uppdaterar …" : item.label}</button>)}</div>
    </div>}
  </section>;
}
