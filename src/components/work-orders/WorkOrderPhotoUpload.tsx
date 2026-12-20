"use client";

import { MaintenanceFilePreview } from "@/components/MaintenanceFilePreview";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { prepareWorkOrderPhotosAction, finalizeWorkOrderPhotosAction } from "@/app/entreprenor/photo-actions";
import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";
import { MAINTENANCE_STAGING_BUCKET } from "@/lib/maintenance-upload";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { WORK_ORDER_PHOTO_LIMIT, WORK_ORDER_PHOTO_PHASES, WORK_ORDER_PHOTO_MAX_BYTES, type WorkOrderPhotoPhase } from "@/lib/work-order-photos";

type Selected = { id: string; file: File };
export function WorkOrderPhotoUpload({ workOrderId }: { workOrderId: string }) {
  const router = useRouter();
  const id = useId();
  const lock = useRef(false);
  const feedback = useRef<HTMLParagraphElement>(null);
  const [phase, setPhase] = useState<WorkOrderPhotoPhase>("BEFORE");
  const [files, setFiles] = useState<Selected[]>([]);
  const [pending, setPending] = useState(false);
  const [progress, setProgress] = useState("");
  const [result, setResult] = useState<{ status: "error" | "success"; message: string } | null>(null);
  useEffect(() => { if (result) feedback.current?.focus(); }, [result]);

  function select(next: Selected[]) {
    if (next.length > WORK_ORDER_PHOTO_LIMIT || next.some(({ file }) => !["image/jpeg", "image/png", "image/webp"].includes(file.type) || !file.size || file.size > WORK_ORDER_PHOTO_MAX_BYTES || !file.name.trim() || file.name.length > 200)) {
      setResult({ status: "error", message: "Välj högst fem JPG-, PNG- eller WebP-bilder på högst 10 MB vardera. Ditt tidigare urval finns kvar." }); return;
    }
    setFiles(next); setResult(null);
  }

  async function save() {
    if (lock.current) return false;
    if (!files.length) return true;
    lock.current = true; setPending(true); setResult(null); setProgress("Förbereder bilderna …");
    try {
      const metadata = await Promise.all(files.map(async ({ id: fileId, file }) => {
        const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
        return { id: fileId, name: file.name, type: file.type, size: file.size, sha256: Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("") };
      }));
      const prepared = await prepareWorkOrderPhotosAction({ workOrderId, phase, files: metadata });
      if (prepared.status !== "ready") { setResult({ status: "error", message: prepared.message }); return false; }
      const staging = createBrowserSupabaseClient().storage.from(MAINTENANCE_STAGING_BUCKET);
      let completed = 0;
      const uploads = await Promise.allSettled(prepared.uploads.map(async (grant, index) => {
        if (!grant) throw new Error("upload_unavailable");
        if (grant.replay) return grant.claim;
        const { error } = await staging.uploadToSignedUrl(grant.path, grant.token, files[index].file, { contentType: files[index].file.type });
        if (error) throw error;
        completed += 1; setProgress(`Laddat upp ${completed} av ${files.length} bilder …`);
        return grant.claim;
      }));
      const claims = uploads.flatMap(upload => upload.status === "fulfilled" ? [upload.value] : []);
      if (!claims.length) { setResult({ status: "error", message: "Bilderna kunde inte laddas upp. Kontrollera anslutningen och försök igen. Urvalet finns kvar." }); return false; }
      setProgress("Sparar bilderna på arbetsordern …");
      const saved = await finalizeWorkOrderPhotosAction({ workOrderId, claims });
      const remaining = files.filter(file => !saved.savedIds.includes(file.id));
      setFiles(remaining);
      if (saved.savedIds.length) router.refresh();
      if (remaining.length) { setResult({ status: "error", message: saved.status === "error" ? saved.message : `${remaining.length} bilder återstår. Urvalet finns kvar; försök igen.` }); return false; }
      setResult({ status: "success", message: saved.message });
      return true;
    } catch {
      setResult({ status: "error", message: "Svaret uteblev. Dina filer finns kvar. Försök igen; redan sparade bilder läggs inte till igen." }); return false;
    } finally { lock.current = false; setPending(false); setProgress(""); }
  }

  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); void save(); }
  return <>
    <UnsavedChangesGuard dirty={files.length > 0} busy={pending} save={save} />
    <form onSubmit={submit} aria-busy={pending} className="space-y-3 border-t border-stone-200 pt-4">
      <h3 className="font-semibold">Lägg till arbetsbilder</h3>
      <p id={`${id}-help`} className="text-sm text-stone-600">Högst fem före- och fem efterbilder per arbetsorder. JPG, PNG eller WebP, högst 10 MB per bild. Ett nytt filval ersätter urvalet. Bilderna delas med förvaltningen.</p>
      <fieldset disabled={pending} className="space-y-3">
        <div><label htmlFor={`${id}-phase`} className="label">När togs bilderna?</label><select id={`${id}-phase`} value={phase} onChange={event => {
          if (result?.status === "error" && files.length && !window.confirm("Kontrollera först om bilderna redan sparats på arbetsordern. Vill du lägga till urvalet som nya bilder i den andra fasen?")) return;
          setPhase(event.target.value as WorkOrderPhotoPhase);
          // Phase is part of the stored identity. A changed phase is a new intent.
          setFiles(files.map(item => ({ ...item, id: crypto.randomUUID() })));
          setResult(null);
        }} className="input">{Object.entries(WORK_ORDER_PHOTO_PHASES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        <div><label htmlFor={`${id}-files`} className="label">Välj arbetsbilder</label><input id={`${id}-files`} type="file" accept="image/jpeg,image/png,image/webp" multiple aria-describedby={`${id}-help`} className="input" onChange={event => { select(Array.from(event.target.files ?? []).map(file => ({ id: crypto.randomUUID(), file }))); event.target.value = ""; }} /></div>
        <div className="sm:hidden"><label htmlFor={`${id}-camera`} className="label">Ta en arbetsbild</label><input id={`${id}-camera`} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={files.length >= WORK_ORDER_PHOTO_LIMIT} className="input" onChange={event => { const file = event.target.files?.[0]; if (file) select([...files, { id: crypto.randomUUID(), file }]); event.target.value = ""; }} /></div>
        {files.length > 0 && <ul className="space-y-2">{files.map(({ id: fileId, file }, index) => <li key={fileId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-stone-50 p-3 text-sm"><MaintenanceFilePreview file={file} /><span className="min-w-0 break-all">Bild {index + 1} · {WORK_ORDER_PHOTO_PHASES[phase]} · {file.name} · {Math.max(1, Math.round(file.size / 1024))} kB</span><button type="button" className="btn-secondary" aria-label={`Ta bort bild ${index + 1}, ${file.name} ur urvalet`} onClick={() => setFiles(files.filter(item => item.id !== fileId))}>Ta bort</button></li>)}</ul>}
      </fieldset>
      {result && <p ref={feedback} tabIndex={-1} role={result.status === "error" ? "alert" : "status"} className={result.status === "error" ? "text-sm text-red-800" : "text-sm text-brand-800"}>{result.message}</p>}
      {pending && <p role="status" className="text-sm">{progress}</p>}
      <button type="submit" disabled={pending || !files.length} className="btn-primary">{pending ? "Laddar upp …" : result?.status === "error" ? "Försök igen med kvarvarande bilder" : "Spara arbetsbilder"}</button>
    </form>
  </>;
}
