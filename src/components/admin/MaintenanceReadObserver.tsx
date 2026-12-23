"use client";

import { useEffect, useRef, useState } from "react";
import { markVisibleMaintenanceCommunication } from "@/app/admin/felanmalan/state-actions";

/** Only mounted, visible items are acknowledged. RSC rendering/prefetch is read-only. */
export function MaintenanceReadObserver({ requestId, initialSnapshot, commentIds }: { requestId: string; initialSnapshot: string | null; commentIds: string[] }) {
  const [status, setStatus] = useState<"idle" | "saving" | "error">("idle");
  const [message, setMessage] = useState("");
  const [requiresReload, setRequiresReload] = useState(false);
  const observed = useRef(new Set<string>());
  const inFlight = useRef(false);
  const failed = useRef<{ requestId: string; ids: string[]; snapshot: string | null } | null>(null);
  const retry = useRef(() => {});
  const wake = useRef(() => {});
  const idsKey = JSON.stringify(commentIds);

  useEffect(() => {
    const container = document.getElementById(`maintenance-case-${requestId}`);
    if (!container || !window.IntersectionObserver) return;
    const allowed = new Set<string>(JSON.parse(idsKey));
    if (initialSnapshot) allowed.add("initial");
    const visible = new Map<string, HTMLElement>();
    const since = new Map<string, number>();
    const header = document.querySelector<HTMLElement>("#admin-header, header.sticky");
    let disposed = false;
    let timer: number | undefined;
    function schedule() {
      if (timer !== undefined) window.clearTimeout(timer);
      if (disposed || failed.current || document.visibilityState !== "visible") {
        since.clear();
        return;
      }
      const top = Math.max(0, header?.getBoundingClientRect().bottom ?? 0);
      const now = performance.now();
      const ready: string[] = [];
      let next = Infinity;
      for (const [id, element] of visible) {
        if (observed.current.has(id)) continue;
        const rect = element.getBoundingClientRect();
        const start = Math.max(top, rect.top);
        const end = Math.min(window.innerHeight, rect.bottom);
        const x = (Math.max(0, rect.left) + Math.min(window.innerWidth, rect.right)) / 2;
        // A short reply must fit, while a long reply can fill the available viewport.
        if (end <= start || end - start < Math.min(rect.height, 48)
          || !element.contains(document.elementFromPoint(x, (start + end) / 2))) {
          since.delete(id);
          continue;
        }
        const first = since.get(id) ?? now;
        since.set(id, first);
        const remaining = first + 200 - now;
        if (remaining <= 0) ready.push(id);
        else next = Math.min(next, remaining);
      }
      if (inFlight.current) return;
      if (ready.length) void flush(ready);
      else if (Number.isFinite(next)) timer = window.setTimeout(schedule, Math.ceil(next));
    }
    async function flush(ready: string[]) {
      const ids = ready.filter(id => id !== "initial").slice(0, 50);
      const includeInitial = ready.includes("initial") && !!initialSnapshot;
      if (ids.length === 0 && !includeInitial) return;
      const batch = { requestId, ids, snapshot: includeInitial ? initialSnapshot : null };
      inFlight.current = true;
      setStatus("saving");
      try {
        const result = await markVisibleMaintenanceCommunication(requestId, ids, batch.snapshot);
        if (result.status === "error") {
          failed.current = batch;
          setStatus("error"); setMessage(result.message ?? "Läsmarkeringen kunde inte sparas."); setRequiresReload(result.requiresReload === true);
        } else {
          for (const id of includeInitial ? ["initial", ...ids] : ids) { since.delete(id); observed.current.add(id); }
          setStatus("idle");
        }
      } catch {
        failed.current = batch;
        setStatus("error"); setMessage("Anslutningen bröts. Visad kommunikation kunde inte markeras som läst.");
      } finally { inFlight.current = false; wake.current(); }
    }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const id = (entry.target as HTMLElement).dataset.maintenanceRead;
        if (!id || !allowed.has(id)) continue;
        if (entry.isIntersecting) visible.set(id, entry.target as HTMLElement);
        else { visible.delete(id); since.delete(id); }
      }
      schedule();
    }, { threshold: 0 });
    container.querySelectorAll<HTMLElement>("[data-maintenance-read]").forEach(element => observer.observe(element));
    const resize = new ResizeObserver(schedule);
    if (header) resize.observe(header);
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    document.addEventListener("visibilitychange", schedule);
    wake.current = schedule;
    retry.current = () => {
      // Reaching the retry button can scroll the previously seen reply off screen.
      // Retry exactly the failed batch, never a new message or a changed snapshot.
      const batch = failed.current;
      if (!batch || disposed || inFlight.current) return;
      if (batch.requestId !== requestId || batch.ids.some(id => !allowed.has(id))
        || (batch.snapshot !== null && batch.snapshot !== initialSnapshot)) {
        setMessage("Ärendet har ändrats. Ladda om för att uppdatera läsmarkeringen.");
        setRequiresReload(true);
        return;
      }
      failed.current = null;
      setRequiresReload(false);
      void flush(batch.snapshot === null ? batch.ids : ["initial", ...batch.ids]);
    };
    return () => {
      disposed = true;
      observer.disconnect();
      resize.disconnect();
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      document.removeEventListener("visibilitychange", schedule);
      if (timer !== undefined) window.clearTimeout(timer);
      retry.current = () => {};
      wake.current = () => {};
    };
  }, [requestId, idsKey, initialSnapshot]);

  return <div className="space-y-2 text-sm text-stone-600">
    <p>Oläst gäller dig personligen. Anmälan och nya svar från boende markeras som lästa när de visas på skärmen. Äldre meddelanden ingår inte i antalet olästa.</p>
    {status === "saving" && <p role="status">Sparar din läsmarkering …</p>}
    {status === "error" && <div role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-900"><p>{message}</p><button type="button" className="btn-secondary mt-2" onClick={() => requiresReload ? window.location.reload() : retry.current()}>{requiresReload ? "Ladda om ärendet" : "Försök igen med läsmarkeringen"}</button></div>}
  </div>;
}
