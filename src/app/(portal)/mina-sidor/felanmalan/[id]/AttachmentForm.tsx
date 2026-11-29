"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { MAINTENANCE_STAGING_BUCKET, MAX_MAINTENANCE_FILES, maintenanceUploadFile } from "@/lib/maintenance-upload";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { finalizeExistingMaintenanceUploadAction, prepareExistingMaintenanceUploadAction } from "./attachment-actions";
import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";
import { MaintenanceFilePreview } from "@/components/MaintenanceFilePreview";

type SelectedAttachment = { file: File; slot?: number };

/** Retains the actual files and their durable slots after a partial upload. */
export function AttachmentForm({ requestId, initialFiles = [], initialOperationId }: {
  requestId: string;
  initialFiles?: SelectedAttachment[];
  initialOperationId?: string;
}) {
  const router = useRouter();
  const id = useId();
  const operation = useRef(initialOperationId);
  const lock = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState(initialFiles);
  const [pending, setPending] = useState(false);
  const [progress, setProgress] = useState("");
  const [result, setResult] = useState<{ status: "error" | "success"; message: string } | null>(null);

  function select(next: SelectedAttachment[]) {
    if (next.length > MAX_MAINTENANCE_FILES || next.some(({ file }) => !maintenanceUploadFile.safeParse({ name: file.name, size: file.size, type: file.type }).success)) {
      setResult({ status: "error", message: "Välj högst fem JPG-, PNG-, WebP- eller PDF-filer på högst 10 MB vardera. Ditt tidigare urval finns kvar." });
      return;
    }
    setFiles(next); setResult(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || !files.length) return;
    lock.current = true; setPending(true); setResult(null); setProgress("Förbereder bilagor …");
    try {
      operation.current ||= crypto.randomUUID();
      const metadata = await Promise.all(files.map(async ({ file, slot }) => {
        const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
        const sha256 = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
        return { name: file.name, type: file.type, size: file.size, sha256, slot };
      }));
      const prepared = await prepareExistingMaintenanceUploadAction({ requestId, operationId: operation.current, files: metadata });
      if (prepared.status !== "ready") { setResult({ status: "error", message: prepared.message }); return; }
      const selected = files.map((item, index) => ({ ...item, slot: prepared.slots[index] }));
      setFiles(selected);
      const staging = createBrowserSupabaseClient().storage.from(MAINTENANCE_STAGING_BUCKET);
      let completed = 0;
      const uploads = await Promise.allSettled(prepared.uploads.map(async (grant, index) => {
        if (!grant) throw new Error("upload_unavailable");
        const { error } = await staging.uploadToSignedUrl(grant.path, grant.token, selected[index].file, { contentType: selected[index].file.type });
        if (error) throw error;
        completed += 1; setProgress(`Laddat upp ${completed} av ${selected.length} bilagor …`);
        return grant.claim;
      }));
      const claims = uploads.flatMap(upload => upload.status === "fulfilled" ? [upload.value] : []);
      if (!claims.length) { setResult({ status: "error", message: "Bilagorna kunde inte laddas upp. Kontrollera anslutningen och försök igen. Filurvalet finns kvar." }); return; }
      setProgress("Sparar bilagorna i ärendet …");
      const saved = await finalizeExistingMaintenanceUploadAction({ requestId, operationId: operation.current, claims });
      const remaining = selected.filter(item => !saved.uploadedSlots.includes(item.slot));
      setFiles(remaining);
      if (saved.uploadedSlots.length) router.refresh();
      if (remaining.length) setResult({ status: "error", message: saved.status === "error" ? saved.message : `${remaining.length} bilagor återstår. Filurvalet finns kvar; försök igen.` });
      else {
        setResult({ status: "success", message: saved.message });
        operation.current = undefined;
        if (input.current) input.current.value = "";
      }
    } catch {
      setResult({ status: "error", message: "Svaret uteblev. Dina filer finns kvar. Försök igen; redan sparade bilagor läggs inte till igen." });
    } finally { lock.current = false; setPending(false); setProgress(""); }
  }

  return <form onSubmit={submit} aria-busy={pending} className="mt-4 space-y-3 border-t border-stone-200 pt-4">
    <UnsavedChangesGuard dirty={files.length > 0} busy={pending} />
    <h3 className="font-semibold">{initialFiles.length ? "Slutför bilagorna" : "Lägg till bilagor"}</h3>
    <p id={`${id}-help`} className="text-sm text-stone-600">Ärendet kan ha högst fem bilagor. JPG, PNG, WebP eller PDF, högst 10 MB per fil. Ett nytt filval ersätter det aktuella urvalet.</p>
    <label htmlFor={id} className="label">Välj bilder eller dokument</label>
    <input id={id} ref={input} type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" disabled={pending} className="input" aria-describedby={`${id}-help`}
      onChange={event => { select(Array.from(event.target.files ?? []).map(file => ({ file }))); event.target.value = ""; }} />
    <div className="sm:hidden"><label htmlFor={`${id}-camera`} className="label">Ta en bild</label><input id={`${id}-camera`} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={pending || files.length >= MAX_MAINTENANCE_FILES} className="input" onChange={event => { const file = event.target.files?.[0]; if (file) select([...files, { file }]); event.target.value = ""; }} /></div>
    {files.length > 0 && <ul className="space-y-2">{files.map(({ file }, index) => <li key={`${file.name}-${index}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-stone-50 p-3 text-sm"><MaintenanceFilePreview file={file} /><span className="min-w-0 flex-1 break-all">{file.name}</span><button type="button" disabled={pending} className="btn-secondary" aria-label={`Ta bort ${file.name} ur urvalet`} onClick={() => setFiles(files.filter((_, position) => position !== index))}>Ta bort</button></li>)}</ul>}
    {result && <p role={result.status === "error" ? "alert" : "status"} className={result.status === "error" ? "text-sm text-red-800" : "text-sm text-brand-800"}>{result.message}</p>}
    <SessionRecoveryNotice message={result?.message} />
    {pending && <p role="status" className="text-sm">{progress}</p>}
    <button type="submit" disabled={pending || !files.length} className="btn-secondary">{pending ? "Laddar upp …" : result?.status === "error" ? "Försök igen med kvarvarande filer" : "Spara bilagor"}</button>
  </form>;
}
