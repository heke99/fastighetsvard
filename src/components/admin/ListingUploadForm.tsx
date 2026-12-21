"use client";

import { listingFileSize } from "@/lib/listing-upload-labels";
import Link from "next/link";
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { prepareListingMediaAction, type AdminFormState } from "@/app/admin/actions";
import { LISTING_STAGE_BUCKET, LISTING_MEDIA_MAX_FILES, LISTING_MEDIA_MAX_PIXELS, type ListingMediaKind } from "@/lib/listing-upload";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { ActionForm } from "./ActionForm";
import { settleWithConcurrency } from "@/lib/settle-with-concurrency";
import { listingFileAccept, prepareListingFiles, type ListingFileRejection } from "@/lib/listing-file-conversion";

type UploadGrant = { path: string; token: string; ticket: string; expiresAt: number; upsert: boolean; scope: string };
type SelectedFile = { file: File; kind: ListingMediaKind; upload?: UploadGrant; staged?: boolean };
type UploadState = "waiting" | "uploading" | "uploaded" | "error" | "invalid";
const maxMegapixels = LISTING_MEDIA_MAX_PIXELS / 1_000_000;
const uploadLabels: Record<UploadState, string> = {
  waiting: "Väntar på uppladdning",
  uploading: "Laddar upp …",
  uploaded: "Uppladdad · sparar kopplingen till objektet",
  error: "Uppladdningen misslyckades · filen finns kvar för nytt försök",
  invalid: `Bilden kunde inte läsas eller är större än ${maxMegapixels} megapixlar.`,
};
const FilesContext = createContext<{ files: SelectedFile[]; states: Map<File, UploadState>; busy: boolean; replace: (kind: ListingMediaKind, files: File[]) => void; append: (kind: ListingMediaKind, files: File[]) => void; clear: () => void } | null>(null);

export function useListingUploadSelection() {
  const context = useContext(FilesContext);
  return context ? { hasFiles: context.files.length > 0, clear: context.clear } : null;
}

export function ListingFileInput({ kind, label }: { kind: ListingMediaKind; label: string }) {
  const context = useContext(FilesContext);
  const id = useId();
  const [previews, setPreviews] = useState<{ file: File; url: string }[]>([]);
  const files = context?.files;
  useEffect(() => {
    const items = (files ?? []).filter(item => item.kind === kind).map(item => ({ file: item.file, url: URL.createObjectURL(item.file) }));
    setPreviews(items);
    return () => items.forEach(item => URL.revokeObjectURL(item.url));
  }, [files, kind]);
  if (!context) return null;
  return <div className="space-y-2">
    <label htmlFor={id} className="label">{label}</label>
    <input id={id} type="file" accept={listingFileAccept(kind)} multiple disabled={context.busy} className="input"
      onChange={event => { const additions = Array.from(event.target.files ?? []); event.target.value = ""; context.append(kind, additions); }} />
    <p className="text-xs text-stone-600">{kind === "FLOORPLAN" ? "PDF-planritningar omvandlas till en bild per sida. Originalfilen sparas inte." : `Högst ${maxMegapixels} megapixlar per bild. JPG, PNG, WebP, AVIF och HEIC/HEIF när webbläsaren kan läsa formatet.`}</p>
    <ul className="grid grid-cols-2 gap-2">{previews.map(({ file, url }, index) => <li key={`${file.name}-${file.size}-${index}`} className="rounded-lg border bg-white p-2">
      <img src={url} alt={`Förhandsvisning: ${file.name}`} width={160} height={120} className="aspect-[4/3] w-full rounded object-cover" />
      <p className="mt-1 break-words text-xs">{file.name} · {listingFileSize(file.size)}</p>
      {context.states.has(file) && <div role="status" className="mt-2 space-y-1 text-xs"><p>{uploadLabels[context.states.get(file)!]}</p>{context.states.get(file) === "uploading" ? <progress className="w-full" aria-label={`Laddar upp ${file.name}`} /> : context.states.get(file) === "uploaded" ? <progress className="w-full" max={1} value={1} aria-label={`${file.name} uppladdad`} /> : null}</div>}
      <button type="button" disabled={context.busy} className="btn-secondary mt-1 w-full px-2" aria-label={`Ta bort ${file.name} från urvalet`} onClick={() => context.replace(kind, previews.filter((_, i) => i !== index).map(item => item.file))}>Ta bort</button>
    </li>)}</ul>
  </div>;
}

export function ListingUploadForm({ action, submitLabel, children }: {
  action: (state: AdminFormState, formData: FormData) => Promise<AdminFormState>;
  submitLabel: string;
  children: ReactNode;
}) {
  const [files, setFiles] = useState<SelectedFile[]>([]);
  const [uploadStates, setUploadStates] = useState(new Map<File, UploadState>());
  const [error, setError] = useState("");
  const [rejectedFiles, setRejectedFiles] = useState<ListingFileRejection[]>([]);
  const [preparing, setPreparing] = useState(false);
  const preparingRef = useRef(false);
  const [progress, setProgress] = useState<{ completed: number; total: number; phase: string } | null>(null);
  const [duplicates, setDuplicates] = useState<string[]>([]);
  const [replacing, setReplacing] = useState(false);
  const [created, setCreated] = useState<{ id: string; message: string } | null>(null);
  const [uncertainCreation, setUncertainCreation] = useState(false);
  const [resetConfirmed, setResetConfirmed] = useState(false);
  const creationSnapshot = useRef<FormData | null>(null);
  const operation = useRef<{ key: string; id: string } | null>(null);

  function copyData(data: FormData) {
    const copy = new FormData();
    for (const [key, value] of data) if (key !== "listingMediaTicket") copy.append(key, value);
    return copy;
  }

  function replace(kind: ListingMediaKind, additions: File[]) {
    const next = [
      ...files.filter(item => item.kind !== kind),
      ...Array.from(new Set(additions), file => files.find(item => item.kind === kind && item.file === file) ?? { file, kind }),
    ];
    setFiles(next);
  }

  async function append(kind: ListingMediaKind, additions: File[]) {
    if (!additions.length || preparingRef.current || progress) return;
    const existing = files.filter(item => item.kind === kind).map(item => item.file);
    preparingRef.current = true;
    setPreparing(true);
    setError("");
    setRejectedFiles([]);
    try {
      const selection = await prepareListingFiles(additions, kind, LISTING_MEDIA_MAX_FILES - files.length);
      const unique = [...existing];
      const hashes = new Map<File, string>();
      async function fingerprint(file: File) {
        const cached = hashes.get(file);
        if (cached) return cached;
        const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
        const value = Array.from(new Uint8Array(hash)).join(",");
        hashes.set(file, value);
        return value;
      }
      for (const file of selection.files) {
        let duplicate = false;
        for (const previous of unique) {
          if (file.size === previous.size && await fingerprint(file) === await fingerprint(previous)) {
            duplicate = true;
            break;
          }
        }
        if (duplicate) selection.rejected.push({ name: file.name, reason: "Filen finns redan i urvalet." });
        else unique.push(file);
      }
      if (unique.length > existing.length) replace(kind, unique);
      setRejectedFiles(selection.rejected);
    } catch {
      setError("Urvalet kunde inte kontrolleras. Välj filerna igen.");
    } finally {
      preparingRef.current = false;
      setPreparing(false);
    }
  }

  async function submit(state: AdminFormState, formData: FormData): Promise<AdminFormState> {
    if (preparingRef.current) return {status:"error",message:"Filerna förbereds fortfarande. Försök igen när de är klara."};
    setError("");
    const data = (created || uncertainCreation) && creationSnapshot.current ? copyData(creationSnapshot.current) : copyData(formData);
    const unitId = String(data.get("unitId") ?? "");
    const listingId = String(data.get("listingId") ?? "") || undefined;
    const creating = !listingId;
    let invokingAction = false;
    try {
      if (creating) {
        const key = `listing-create-operation:${unitId}`;
        if (operation.current?.key !== key) {
          let stored: string | null = null;
          try { stored = sessionStorage.getItem(key); } catch { /* The in-memory operation still covers retries. */ }
          const id = stored && /^[a-f0-9-]{36}$/i.test(stored) ? stored : crypto.randomUUID();
          operation.current = { key, id };
          try { sessionStorage.setItem(key, id); } catch { /* Proceed with the retained in-memory operation. */ }
        }
        data.set("operationId", operation.current.id);
        if (!created && !uncertainCreation) creationSnapshot.current = copyData(data);
      }
      let selected = [...files];
      if (selected.length) {
        setUploadStates(new Map(selected.map(item => [item.file, item.staged ? "uploaded" : "waiting"])));
        const scope = `${unitId}:${listingId ?? ""}`;
        setProgress({ completed: 0, total: selected.length, phase: "Förbereder bilder …" });
        const needingGrant = selected.flatMap((item, index) => !item.upload || item.upload.scope !== scope || !item.staged || item.upload.expiresAt <= Date.now() + 1000 ? [index] : []);
        if (needingGrant.length) {
          const prepared = await prepareListingMediaAction({ unitId, listingId, files: needingGrant.map(index => {
            const { file, kind, upload } = selected[index];
            return { name: file.name, type: file.type, size: file.size, kind, resumeTicket: upload?.scope === scope ? upload.ticket : undefined };
          }) });
          if (!prepared.uploads || prepared.uploads.length !== needingGrant.length) {
            setUploadStates(new Map(selected.map(item => [item.file, item.staged ? "uploaded" : "error"])));
            return { status: "error", message: prepared.error ?? "Bilderna kunde inte förberedas. Filurvalet finns kvar." };
          }
          needingGrant.forEach((index, position) => { selected[index] = { ...selected[index], upload: { ...prepared.uploads![position], scope }, staged: false }; });
          setFiles(selected);
        }
        const staging = createBrowserSupabaseClient().storage.from(LISTING_STAGE_BUCKET);
        let completed = 0;
        const outcomes = await settleWithConcurrency(selected, 3, async (item) => {
          const { file, upload } = item;
          try {
            if (!upload) throw new Error("upload_missing");
            if (!item.staged) {
              setUploadStates(previous => new Map(previous).set(file, "uploading"));
              const result = await staging.uploadToSignedUrl(upload.path, upload.token, file, { contentType: file.type, upsert: upload.upsert });
              if (result.error) throw new Error("upload_failed");
            }
            setUploadStates(previous => new Map(previous).set(file, "uploaded"));
            completed += 1;
            setProgress({ completed, total: selected.length, phase: "Laddar upp bilder …" });
            return upload.ticket;
          } catch (cause) {
            setUploadStates(previous => new Map(previous).set(file, "error"));
            throw cause;
          }
        });
        selected = selected.map((item, index) => ({ ...item, staged: outcomes[index].status === "fulfilled" }));
        setFiles(selected);
        if (outcomes.some(outcome => outcome.status === "rejected")) return { status: "error", message: "Alla bilder kunde inte laddas upp. Formuläret och filurvalet finns kvar. Kontrollera anslutningen och försök igen." };
        for (const outcome of outcomes) if (outcome.status === "fulfilled") data.append("listingMediaTicket", outcome.value);
      }
      setProgress({ completed: files.length, total: files.length, phase: "Sparar annonsuppgifter …" });
      invokingAction = true;
      const response = await action(state, data);
      const duplicateIds = response.data?.duplicateMediaIds;
      setDuplicates(Array.isArray(duplicateIds) ? duplicateIds.filter((id): id is string =>
        typeof id === "string" && /^[A-Za-z0-9_-]+$/.test(id)) : []);
      const uploadedIds = Array.isArray(response.data?.uploadedIds) ? response.data.uploadedIds.filter((id): id is string => typeof id === "string") : [];
      const failedIds = Array.isArray(response.data?.failedIds) ? response.data.failedIds.filter((id): id is string => typeof id === "string") : [];
      const invalidImageIds = Array.isArray(response.data?.invalidImageIds) ? response.data.invalidImageIds : [];
      const remaining = selected.filter(item => !item.upload || !uploadedIds.includes(item.upload.path))
        .map(item => item.upload && failedIds.includes(item.upload.path) ? { ...item, staged: false } : item);
      setFiles(remaining);
      setReplacing(remaining.length > 0);
      const remainingStates = remaining.map((item): [File, UploadState] => [
        item.file, item.upload && invalidImageIds.includes(item.upload.path) ? "invalid" : item.staged ? "uploaded" : "error",
      ]);
      setUploadStates(new Map(remainingStates));
      if (creating && typeof response.data?.listingId === "string") {
        setCreated({ id: response.data.listingId, message: response.message ?? "Annonsen skapades." });
        setUncertainCreation(false);
        if (operation.current) try { sessionStorage.removeItem(operation.current.key); } catch { /* The confirmed receipt is still shown. */ }
      } else if (creating && !created && response.data?.retrySameRequest === true) {
        setUncertainCreation(true);
      } else if (creating && !uncertainCreation) {
        creationSnapshot.current = null;
      }
      if (Array.isArray(duplicateIds) && duplicateIds.length) {
        return { ...response, status: "error", message: "Filer som redan finns på objektet har inte lagts till igen. Kontrollera återstående urval." };
      }
      if (invalidImageIds.length) {
        const retryMessage = remainingStates.some(([, status]) => status !== "invalid") ? " Försök sedan igen med de kvarvarande filerna." : "";
        return { ...response, status: "error", message: `${response.message ?? ""} Ta bort de markerade bilderna eller välj andra filer.${retryMessage}`.trim() };
      }
      if (response.status === "success" && remaining.length) return { ...response, status: "error", message: `${response.message ?? "Annonsen är sparad."} Försök igen med de kvarvarande filerna.` };
      return response;
    } catch {
      setUploadStates(previous => new Map([...previous].map(([file, status]) => [file, status === "uploaded" ? status : "error"])));
      if (creating && !created && invokingAction) setUncertainCreation(true);
      return { status: "error", message: "Svaret uteblev. Dina uppgifter och valda filer finns kvar. Försök igen med samma försök; en redan skapad annons eller bild läggs inte till igen." };
    }
    finally { setProgress(null); }
  }

  function restartCreation() {
    if (!resetConfirmed || !operation.current) return;
    const { key } = operation.current;
    const id = crypto.randomUUID();
    try { sessionStorage.removeItem(key); sessionStorage.setItem(key, id); } catch { /* Keep the explicitly chosen new attempt in memory. */ }
    operation.current = { key, id };
    creationSnapshot.current = null;
    setUncertainCreation(false); setResetConfirmed(false);
    setError("Du kan redigera uppgifterna och börja ett nytt försök. Dina valda filer finns kvar.");
  }

  return <FilesContext.Provider value={{ files, states: uploadStates, busy: progress !== null || preparing, replace, append, clear: () => { setFiles([]); setDuplicates([]); setUploadStates(new Map()); setError(""); setRejectedFiles([]); } }}>
    {duplicates.length > 0 && <div role="alert" className="space-y-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
      <p>De här filerna finns redan på objektet. Ta bort kopiorna ur urvalet. De befintliga bilderna behålls.</p>
      {duplicates.map(id => <img key={id} src={`/api/media/annons/${id}?w=320`} alt="Befintlig bild" loading="lazy" className="h-20 w-24 object-contain" />)}
    </div>}
    {created && <div role="status" className="space-y-3 rounded-lg bg-brand-50 p-4">
      <p className="font-medium text-brand-900">{created.message}</p>
      <div className="flex flex-wrap gap-2">
        <Link href={`/admin/annonser?hantera=${encodeURIComponent(created.id)}`} className="btn-primary">Fortsätt redigera och publicera</Link>
        {/* Reload even on the same URL to start with a clean form and operation. */}
        {!files.length && !preparing && progress === null && <form method="get" action="/admin/annonser">
          <input type="hidden" name="vy" value="ny" />
          <button type="submit" className="btn-secondary">Skapa nästa annons</button>
        </form>}
      </div>
    </div>}
    {(!created || replacing || files.length > 0) && <ActionForm action={submit} submitDisabled={preparing || Boolean(created && !files.length)} submitLabel={created ? "Slutför kvarvarande filer" : uncertainCreation ? "Kontrollera samma skapandeförsök igen" : submitLabel}>
      {created ? <div className="space-y-3"><p className="text-sm text-stone-600">Utkastet är sparat. Välj ersättningsbilder här eller fortsätt redigera utan fler bilder. Kontrollera vilket foto som är omslag före publicering.</p><ListingFileInput kind="IMAGE" label="Kvarvarande bilder" /><ListingFileInput kind="FLOORPLAN" label="Kvarvarande planritningar" /></div>
        : <fieldset disabled={progress !== null || uncertainCreation || preparing} className="space-y-4">{children}</fieldset>}
      {uncertainCreation && <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-stone-700"><p role="status">Uppgifterna behålls tills vi fått svar på om annonsen sparades. Försök igen eller öppna objektets annonser. <Link href={`/admin/annonser?objekt=${encodeURIComponent(String(creationSnapshot.current?.get("unitId") ?? ""))}`} className="text-brand-700 underline">Visa objektets annonser</Link></p><p>Om du börjar om tas ett redan sparat utkast inte bort.</p><label className="flex min-h-11 items-start gap-2"><input type="checkbox" checked={resetConfirmed} disabled={progress !== null} onChange={event => setResetConfirmed(event.target.checked)} className="mt-1 h-4 w-4 shrink-0" />Jag har granskat objektets annonser och vill starta ett nytt försök.</label><button type="button" className="btn-secondary" disabled={!resetConfirmed || progress !== null} onClick={restartCreation}>Avsluta försöket och börja om</button></div>}
      {preparing && <p role="status" aria-live="polite" className="text-sm text-brand-800">Förbereder filer och planritningar …</p>}
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      {rejectedFiles.length > 0 && <div role="alert" className="space-y-2 rounded-lg bg-red-50 p-3 text-sm text-red-800">
        <p className="font-medium">Filer som inte lades till</p>
        <ul className="space-y-2">
          {rejectedFiles.map(({ name, reason }, index) => <li key={`${name}-${index}`} className="break-words">
            <p className="font-medium">{name}</p>
            <p>{reason}</p>
          </li>)}
        </ul>
      </div>}
      {progress && <div role="status" aria-live="polite" className="space-y-2 rounded-lg bg-brand-50 p-3"><p className="text-sm">{progress.phase}{progress.total > 0 && ` ${progress.completed} av ${progress.total} filer.`}</p>{progress.total > 0 && <progress className="w-full" max={progress.total} value={progress.completed} aria-label="Uppladdade filer" />}</div>}
    </ActionForm>}
  </FilesContext.Provider>;
}
