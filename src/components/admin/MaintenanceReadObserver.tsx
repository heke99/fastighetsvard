"use client";

import { useEffect, useRef, useState } from "react";
import { markVisibleMaintenanceCommunication } from "@/app/admin/felanmalan/state-actions";

/** Only mounted, visible items are acknowledged. RSC rendering/prefetch is read-only. */
export function MaintenanceReadObserver({ requestId, initialSnapshot, commentIds }: { requestId: string; initialSnapshot: string | null; commentIds: string[] }) {
  const [status, setStatus] = useState<"idle" | "saving" | "error">("idle");
  const [message, setMessage] = useState("");
  const [requiresReload, setRequiresReload] = useState(false);
  const observed = useRef(new Set<string>());
  const pending = useRef(new Set<string>());
  const inFlight = useRef(false);
  const failed = useRef(false);
  const retry = useRef(() => {});
  const wake = useRef(() => {});
  const idsKey = JSON.stringify(commentIds);

  useEffect(() => {
    const container = document.getElementById(`maintenance-case-${requestId}`);
    if (!container || !window.IntersectionObserver) return;
    const allowed = new Set<string>(JSON.parse(idsKey));
    if (initialSnapshot) allowed.add("initial");
    const visible = new Set<string>();
    let disposed = false;
    let timer: number | undefined;
    function schedule() {
      if (disposed || failed.current || document.visibilityState !== "visible") return;
      for (const id of visible) if (!observed.current.has(id)) pending.current.add(id);
      if (timer !== undefined || inFlight.current || pending.current.size === 0) return;
      timer = window.setTimeout(() => { timer = undefined; void flush(); }, 200);
    }
    async function flush() {
      if (disposed || inFlight.current || document.visibilityState !== "visible") return;
      const ids = [...pending.current].filter(id => id !== "initial").slice(0, 50);
      const includeInitial = pending.current.has("initial") && !!initialSnapshot;
      if (ids.length === 0 && !includeInitial) return;
      inFlight.current = true;
      setStatus("saving");
      try {
        const result = await markVisibleMaintenanceCommunication(requestId, ids, includeInitial ? initialSnapshot : null);
        if (result.status === "error") {
          failed.current = true;
          setStatus("error"); setMessage(result.message ?? "Läsmarkeringen kunde inte sparas."); setRequiresReload(result.requiresReload === true);
        } else {
          for (const id of includeInitial ? ["initial", ...ids] : ids) { pending.current.delete(id); observed.current.add(id); }
          setStatus("idle");
        }
      } catch {
        failed.current = true;
        setStatus("error"); setMessage("Anslutningen bröts. Visad kommunikation kunde inte markeras som läst.");
      } finally { inFlight.current = false; wake.current(); }
    }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const id = (entry.target as HTMLElement).dataset.maintenanceRead;
        if (!id || !allowed.has(id)) continue;
        if (entry.isIntersecting) visible.add(id); else visible.delete(id);
      }
      schedule();
    }, { threshold: 0 });
    container.querySelectorAll<HTMLElement>("[data-maintenance-read]").forEach(element => observer.observe(element));
    const onVisibility = () => schedule();
    document.addEventListener("visibilitychange", onVisibility);
    wake.current = schedule;
    retry.current = () => { failed.current = false; setRequiresReload(false); schedule(); };
    return () => { disposed = true; observer.disconnect(); document.removeEventListener("visibilitychange", onVisibility); if (timer !== undefined) window.clearTimeout(timer); retry.current = () => {}; wake.current = () => {}; };
  }, [requestId, idsKey, initialSnapshot]);

  return <div className="space-y-2 text-sm text-stone-600">
    <p>Oläst gäller dig personligen. Anmälan och nya svar från boende markeras som lästa när de visas på skärmen. Äldre meddelanden ingår inte i antalet olästa.</p>
    {status === "saving" && <p role="status">Sparar din läsmarkering …</p>}
    {status === "error" && <div role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-900"><p>{message}</p><button type="button" className="btn-secondary mt-2" onClick={() => requiresReload ? window.location.reload() : retry.current()}>{requiresReload ? "Ladda om ärendet" : "Försök igen med läsmarkeringen"}</button></div>}
  </div>;
}
