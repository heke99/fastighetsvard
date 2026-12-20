"use client";

import { maintenanceUnitLabel, type MaintenanceUnitLabel } from "@/lib/maintenance-location-label";

import Link from "next/link";
import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";
import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";
import { MaintenanceFilePreview } from "@/components/MaintenanceFilePreview";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import {
  MAINTENANCE_STAGING_BUCKET,
  maintenanceUploadFile,
  MAX_MAINTENANCE_FILES,
} from "@/lib/maintenance-upload";
import { createMaintenanceAction, prepareMaintenanceUploadAction, type MaintenanceFormState } from "./actions";
import { AttachmentForm } from "../[id]/AttachmentForm";

const initialState: MaintenanceFormState = { status: "idle" };

import { categories } from "@/lib/portal-maintenance-categories";

export function MaintenanceForm({
  units,
  properties,
  persistenceKey,
  preselectedUnitId,
  initialContactPhone = "",
}: {
  units: (MaintenanceUnitLabel & { id: string })[];
  properties: { id: string; name: string }[];
  persistenceKey: string;
  preselectedUnitId?: string;
  initialContactPhone?: string;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [location, setLocation] = useState(preselectedUnitId ? `unit:${preselectedUnitId}` : units.length === 1 ? `unit:${units[0].id}` : "");
  const [category, setCategory] = useState("");
  const [problem, setProblem] = useState("");
  const manualTitle = useRef(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [emergency, setEmergency] = useState(false);
  const [room, setRoom] = useState("");
  const [discoveredAt, setDiscoveredAt] = useState("");
  const [contactPhone, setContactPhone] = useState(initialContactPhone);
  const [preferredTime, setPreferredTime] = useState("");
  const [masterKeyAllowed, setMasterKeyAllowed] = useState(false);
  const [petsInHome, setPetsInHome] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploadMessage, setUploadMessage] = useState("");
  const [uploadStates, setUploadStates] = useState<Record<number, string>>({});
  const [newAttempt, setNewAttempt] = useState(false);
  const operation = useRef<string | null>(null);
  const [state, formAction, pending] = useActionState(async (previous: MaintenanceFormState, formData: FormData): Promise<MaintenanceFormState> => {
    const files = selectedFiles;
    setNewAttempt(false);
    setUploadMessage("");
    setUploadStates({});
    const fieldErrors: Record<string, string> = {};
    if (title.trim().length < 3) fieldErrors.title = "Ange en rubrik.";
    if (description.trim().length < 10) fieldErrors.description = "Beskriv felet med minst 10 tecken.";
    if (discoveredAt > new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" }).format(new Date())) {
      fieldErrors.discoveredAt = "Datumet får inte ligga i framtiden.";
    }
    if (Object.keys(fieldErrors).length) return { status: "error", message: "Kontrollera fälten nedan.", fieldErrors };
    if (files.length > MAX_MAINTENANCE_FILES || files.some((file) => !maintenanceUploadFile.safeParse({
      name: file.name, type: file.type, size: file.size,
    }).success)) {
      return {
        status: "error",
        message: "Kontrollera bilagorna.",
        fieldErrors: { attachments: "Välj högst 5 JPG-, PNG-, WebP- eller PDF-filer på högst 10 MB vardera." },
      };
    }

    if (!operation.current) {
      try {
        const stored = sessionStorage.getItem(persistenceKey);
        operation.current = stored && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(stored) ? stored : null;
      } catch {
        // The in-memory identifier also covers retries when storage is blocked.
      }
      operation.current ||= crypto.randomUUID();
      try {
        sessionStorage.setItem(persistenceKey, operation.current);
      } catch {
        // Proceed with the in-memory identifier.
      }
    }
    formData.set("operationId", operation.current);
    let failed = 0;
    if (files.length > 0) {
      setUploadMessage("Förbereder bilagor …");
      try {
        const grants = await prepareMaintenanceUploadAction({
          operationId: operation.current,
          locationId: formData.get("locationId"),
          files: await Promise.all(files.map(async (file) => {
            const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
            const sha256 = Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, "0")).join("");
            return { name: file.name, type: file.type, size: file.size, sha256 };
          })),
        });
        const storage = createBrowserSupabaseClient().storage.from(MAINTENANCE_STAGING_BUCKET);
        for (const [index, file] of files.entries()) {
          setUploadMessage(`Laddar upp bilaga ${index + 1} av ${files.length} …`);
          setUploadStates(previous => ({ ...previous, [index]: "Laddar upp …" }));
          const grant = grants?.[index];
          if (!grant) {
            failed += 1;
            setUploadStates(previous => ({ ...previous, [index]: "Kunde inte laddas upp" }));
            continue;
          }
          const { error } = await storage.uploadToSignedUrl(grant.path, grant.token, file, {
            contentType: file.type,
          });
          if (error) { failed += 1; setUploadStates(previous => ({ ...previous, [index]: "Kunde inte laddas upp" })); }
          else { formData.append("attachmentClaim", grant.claim); setUploadStates(previous => ({ ...previous, [index]: "Uppladdad" })); }
        }
      } catch {
        failed = files.length - formData.getAll("attachmentClaim").length;
        setUploadStates(previous => Object.fromEntries(files.map((_, index) => [index, previous[index] === "Uppladdad" ? "Uppladdad" : "Kunde inte laddas upp"])));
      }
    }
    formData.set("failedUploads", String(failed));
    setUploadMessage("Registrerar felanmälan …");

    try {
      const result = await createMaintenanceAction(previous, formData);
      if (result.status === "saved") {
        try {
          sessionStorage.removeItem(persistenceKey);
        } catch {
          // The request is already saved.
        }
      }
      return result;
    } catch {
      return { status: "error", message: "Svaret uteblev. Försök skicka samma felanmälan igen." };
    }
  }, initialState);
  const formRef = useRef<HTMLFormElement>(null);
  const keepForm = useCallback((node: HTMLFormElement | null) => { formRef.current = node; return preserveControlledForm(node); }, []);
  const initialLocation = preselectedUnitId ? `unit:${preselectedUnitId}` : units.length === 1 ? `unit:${units[0].id}` : "";
  const dirty = Boolean(category || problem || title || description || emergency || room || discoveredAt || preferredTime || masterKeyAllowed || petsInHome || selectedFiles.length || location !== initialLocation || contactPhone !== initialContactPhone);
  useEffect(() => {
    if (state.status === "error") {
      (formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? formRef.current?.querySelector<HTMLElement>('[role="alert"]'))?.focus();
    }
  }, [state]);

  if (state.status === "saved" && state.requestId) {
    const storedLocation = state.receipt?.unitId
      ? units.filter(unit => unit.id === state.receipt?.unitId).map(maintenanceUnitLabel).join("")
      : properties.find(property => property.id === state.receipt?.propertyId)?.name;
    return (
      <div className="card space-y-3 p-6">
        <h2 className="text-lg font-semibold">Din felanmälan är mottagen</h2>
        <p role="status">{state.message}</p>
        {state.receipt && (
          <dl className="space-y-1 text-sm">
            <div><dt className="inline font-semibold">Ärende · </dt><dd className="inline">{state.receipt.title}</dd></div>
            <div><dt className="inline font-semibold">Plats · </dt><dd className="inline">{storedLocation || "Öppna felanmälan för platsuppgifter"}</dd></div>
            <div><dt className="inline font-semibold">Kategori · </dt><dd className="inline">{[state.receipt.category, state.receipt.subcategory].filter(Boolean).join(" · ")}</dd></div>
            <div><dt className="inline font-semibold">Akut · </dt><dd className="inline">{state.receipt.isEmergency ? "Ja" : "Nej"}</dd></div>
          </dl>
        )}
        <p className="text-sm text-stone-600">Du kan följa status och eventuella svar i Mina felanmälningar.</p>
        {state.retryAttachmentSlots?.length ? <AttachmentForm requestId={state.requestId} initialOperationId={operation.current ?? undefined}
          initialFiles={selectedFiles.map((file, slot) => ({ file, slot })).filter(item => state.retryAttachmentSlots?.includes(item.slot))} /> : null}
        <Link href={`/mina-sidor/felanmalan/${encodeURIComponent(state.requestId)}`} className="btn-primary">
          Öppna felanmälan
        </Link>
      </div>
    );
  }

  return (
    <form ref={keepForm} action={formAction} aria-busy={pending} className="card space-y-5 p-4 sm:p-6">
      <UnsavedChangesGuard dirty={dirty} busy={pending} />
      {state.status === "error" && !newAttempt && (
        <div role="alert" tabIndex={-1} className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-800">
          {state.message}
        </div>
      )}
      {state.operationConflict && <div className="space-y-2">
        {state.receipt ? <div>
          <p>Registrerad felanmälan #{state.receipt.requestNumber} · {state.receipt.title}</p>
          <Link href={`/mina-sidor/felanmalan/${encodeURIComponent(state.receipt.id)}`} className="btn-secondary">Öppna tidigare felanmälan</Link>
        </div> : <Link href="/mina-sidor/felanmalan" className="btn-secondary">Kontrollera tidigare felanmälningar</Link>}
        <button type="button" className="btn-secondary" disabled={pending || newAttempt} onClick={() => {
          operation.current = crypto.randomUUID();
          try { sessionStorage.setItem(persistenceKey, operation.current); } catch { /* Retain the ID in memory. */ }
          setNewAttempt(true);
        }}>Starta ny felanmälan med dessa uppgifter</button>
        {newAttempt && <p role="status">Nytt försök förberett. Kontrollera uppgifterna och skicka när du är klar.</p>}
      </div>}
      <SessionRecoveryNotice message={state.message} />

      <fieldset disabled={pending} className="space-y-5">
      <fieldset className="rounded-lg border border-stone-200 p-3">
        <legend className="label px-1">Är felet akut?</legend>
        <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
          <input type="checkbox" name="isEmergency" value="1" checked={emergency} onChange={event => setEmergency(event.target.checked)} className="h-5 w-5" />
          Felet behöver åtgärdas akut.
        </label>
        {emergency && <p role="status" className="text-sm font-semibold text-red-800">Använd jourkontakten som anges ovan vid akuta fel. En digital anmälan ersätter inte ett akut telefonsamtal.</p>}
      </fieldset>

      <div>
        <label htmlFor="locationId" className="label">Var är felet? <span aria-hidden="true" className="text-red-600">*</span></label>
        <select id="locationId" name="locationId" aria-invalid={Boolean(state.fieldErrors?.locationId)} aria-describedby={state.fieldErrors?.locationId ? "locationId-error" : undefined} required value={location} onChange={event => {
          setLocation(event.target.value);
          setMasterKeyAllowed(false);
          setPetsInHome(false);
        }} className="input">
          <option value="">Välj objekt eller gemensamt utrymme …</option>
          <optgroup label="Mina objekt">
            {units.map((unit) => (
              <option key={unit.id} value={`unit:${unit.id}`}>{maintenanceUnitLabel(unit)}</option>
            ))}
          </optgroup>
          <optgroup label="Gemensamma utrymmen">
            {properties.map((property) => (
              <option key={property.id} value={`property:${property.id}`}>{property.name}</option>
            ))}
          </optgroup>
        </select>
        {state.fieldErrors?.locationId && <p id="locationId-error" className="form-error">{state.fieldErrors.locationId}</p>}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <fieldset aria-describedby={state.fieldErrors?.category ? "category-error" : undefined}>
            <legend className="label">Vad gäller felet? <span aria-hidden="true" className="text-red-600">*</span></legend>
            <div className="grid grid-cols-2 gap-2">
              {Object.keys(categories).map(value => <label key={value} className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border p-3 text-sm ${category === value ? "border-brand-700 bg-brand-50 font-semibold" : "border-stone-200"}`}>
                <input type="radio" name="category" value={value} required checked={category === value} onChange={() => { setCategory(value); setProblem(""); if (!manualTitle.current) setTitle(""); }} aria-invalid={Boolean(state.fieldErrors?.category)} aria-describedby={state.fieldErrors?.category ? "category-error" : undefined} className="h-5 w-5 shrink-0" />{value}
              </label>)}
            </div>
          </fieldset>
          {category && <div className="mt-3"><label htmlFor="problem" className="label">Typ av problem (valfritt)</label><select id="problem" name="subcategory" value={problem} onChange={event => { const value = event.target.value; if (!manualTitle.current) setTitle(value === "Annat" ? "" : value); setProblem(value); }} className="input"><option value="">Välj problem</option>{categories[category]?.map(value => <option key={value}>{value}</option>)}</select></div>}
          {state.fieldErrors?.category && <p id="category-error" className="form-error">{state.fieldErrors.category}</p>}
        </div>
        <div>
          <label htmlFor="room" className="label">Rum eller område</label>
          <input id="room" name="room" list="maintenance-room-options" value={room} onChange={event => setRoom(event.target.value)} className="input" placeholder="Välj eller skriv en plats" /><datalist id="maintenance-room-options">{["Kök", "Badrum", "Vardagsrum", "Sovrum", "Hall", "Balkong", "Trapphus", "Tvättstuga", "Källare", "Utemiljö"].map(value => <option key={value} value={value} />)}</datalist>
        </div>
      </div>

      <div>
        <label htmlFor="title" className="label">Rubrik <span aria-hidden="true" className="text-red-600">*</span></label>
        <input id="title" name="title" aria-invalid={Boolean(state.fieldErrors?.title)} aria-describedby={state.fieldErrors?.title ? "title-error" : undefined} required maxLength={200} value={title} onChange={event => { manualTitle.current = Boolean(event.target.value.trim()); setTitle(event.target.value); }} className="input" placeholder="Kort beskrivning av felet" />
        {state.fieldErrors?.title && <p id="title-error" className="form-error">{state.fieldErrors.title}</p>}
      </div>

      <div>
        <label htmlFor="description" className="label">Beskrivning <span aria-hidden="true" className="text-red-600">*</span></label>
        <textarea
          id="description"
          name="description"
          aria-invalid={Boolean(state.fieldErrors?.description)}
          aria-describedby={state.fieldErrors?.description ? "description-error" : undefined}
          required
          rows={5}
          value={description} onChange={event => setDescription(event.target.value)}
          className="input"
          placeholder="Beskriv felet: vad som hänt, när det upptäcktes och hur det påverkar dig."
        />
        {state.fieldErrors?.description && <p id="description-error" className="form-error">{state.fieldErrors.description}</p>}
      </div>

      <div>
        <label htmlFor="attachments" className="label">Bilder eller dokument</label>
        <input
          id="attachments"
          ref={fileInput}
          disabled={pending}
          onChange={event => { setUploadStates({}); setSelectedFiles(Array.from(event.target.files ?? [])); }}
          aria-invalid={Boolean(state.fieldErrors?.attachments)}
          aria-describedby={state.fieldErrors?.attachments ? "attachments-help attachments-error" : "attachments-help"}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,application/pdf"
          className="input"
        />
        <p id="attachments-help" className="mt-1 text-xs text-stone-500">Högst 5 filer. JPG, PNG, WebP eller PDF, maximalt 10 MB per fil. Ett nytt filval ersätter tidigare val. Du kan också ta en bild med mobilen.</p>
        <div className="mt-2 sm:hidden"><label className="label" htmlFor="camera-attachment">Ta en bild</label><input id="camera-attachment" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={pending || selectedFiles.length >= MAX_MAINTENANCE_FILES} className="input" onChange={event => { const file = event.currentTarget.files?.[0]; setUploadStates({}); if (file) setSelectedFiles(previous => previous.length < MAX_MAINTENANCE_FILES ? [...previous, file] : previous); event.currentTarget.value = ""; }} /></div>
        {selectedFiles.length > 0 && <ul className="mt-2 space-y-2">{selectedFiles.map((file, index) => <li key={index} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-stone-50 p-2 text-sm"><MaintenanceFilePreview file={file} /><span className="min-w-0 flex-1 break-all">{file.name}{uploadStates[index] && <span className="block text-xs text-stone-600">{uploadStates[index]}</span>}</span><button type="button" disabled={pending} className="btn-secondary" aria-label={`Ta bort ${file.name}`} onClick={() => { setUploadStates({}); setSelectedFiles(previous => previous.filter((_, i) => i !== index)); if (fileInput.current) fileInput.current.value = ""; }}>Ta bort</button></li>)}</ul>}
        {state.fieldErrors?.attachments && <p id="attachments-error" className="form-error">{state.fieldErrors.attachments}</p>}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="discoveredAt" className="label">När upptäcktes felet?</label>
          <input id="discoveredAt" name="discoveredAt" type="date" value={discoveredAt} onChange={event => setDiscoveredAt(event.target.value)} aria-invalid={Boolean(state.fieldErrors?.discoveredAt)} aria-describedby={state.fieldErrors?.discoveredAt ? "discoveredAt-error" : undefined} className="input" />
          {state.fieldErrors?.discoveredAt && <p id="discoveredAt-error" className="form-error">{state.fieldErrors.discoveredAt}</p>}
        </div>
        <div>
          <label htmlFor="contactPhone" className="label">Telefonnummer</label>
          <input id="contactPhone" name="contactPhone" type="tel" autoComplete="tel" value={contactPhone} onChange={event => setContactPhone(event.target.value)} className="input" />
        </div>
        <div>
          <label htmlFor="preferredTime" className="label">Önskad tid för besök</label>
          <input id="preferredTime" name="preferredTime" value={preferredTime} onChange={event => setPreferredTime(event.target.value)} className="input" placeholder="T.ex. vardagar efter kl 15" />
        </div>
      </div>

      {location.startsWith("unit:") && <fieldset className="space-y-2">
        <legend className="label">Tillträde</legend>
        <label className="flex min-h-11 items-start gap-2 text-sm text-stone-700">
          <input type="checkbox" name="masterKeyAllowed" value="1" checked={masterKeyAllowed} onChange={event => setMasterKeyAllowed(event.target.checked)} className="mt-0.5 h-4 w-4 rounded border-stone-300 text-brand-700" />
          <span>Ni får använda huvudnyckel om jag inte är hemma.</span>
        </label>
        <label className="flex min-h-11 items-start gap-2 text-sm text-stone-700">
          <input type="checkbox" name="petsInHome" value="1" checked={petsInHome} onChange={event => setPetsInHome(event.target.checked)} className="mt-0.5 h-4 w-4 rounded border-stone-300 text-brand-700" />
          <span>Det finns husdjur i bostaden.</span>
        </label>

      </fieldset>}

      </fieldset>
      {pending && uploadMessage && <p role="status" className="text-sm font-medium">{uploadMessage}</p>}
      <button type="submit" disabled={pending} className="btn-primary w-full sm:w-auto">
        {pending ? "Skickar …" : "Skicka felanmälan"}
      </button>
    </form>
  );
}
