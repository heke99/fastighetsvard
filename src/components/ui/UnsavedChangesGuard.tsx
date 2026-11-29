"use client";

import { useEffect, useId, useRef, useState } from "react";

type NavigationEvent = Event & { navigationType?: string; destination?: { url: string } };
const activeGuards = new Set<string>();
let permittedNavigation = false;

/** Guard ordinary links, browser navigation where supported, and unload/reload. */
export function UnsavedChangesGuard({ dirty, busy, save }: { dirty: boolean; busy: boolean; save?: () => Promise<boolean> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const navigationRequest = useRef(0);
  const [destination, setDestination] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState("");
  const [otherDrafts, setOtherDrafts] = useState(false);

  useEffect(() => () => { navigationRequest.current += 1; }, []);
  useEffect(() => {
    const resetPermission = () => { permittedNavigation = false; };
    window.addEventListener("pageshow", resetPermission);
    return () => window.removeEventListener("pageshow", resetPermission);
  }, []);

  useEffect(() => {
    if (!dirty && !busy) return;
    activeGuards.add(id);
    const ask = (url: string) => {
      navigationRequest.current += 1;
      setOtherDrafts([...activeGuards].some(guard => guard !== id));
      setLeaving(false); setError(""); setDestination(url); dialog.current?.showModal();
    };
    const onClick = (event: MouseEvent) => {
      if (permittedNavigation || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const anchor = (event.target as Element | null)?.closest<HTMLAnchorElement>("a[href]");
      if (!anchor || anchor.hasAttribute("download") || (anchor.target && anchor.target !== "_self") || anchor.getAttribute("href")?.startsWith("#")) return;
      const target = new URL(anchor.href, window.location.href);
      if (target.origin !== window.location.origin || target.href === window.location.href) return;
      if (target.pathname === window.location.pathname && target.search === window.location.search && target.hash) return;
      event.preventDefault(); event.stopPropagation(); ask(target.href);
    };
    const beforeUnload = (event: BeforeUnloadEvent) => { if (!permittedNavigation) { event.preventDefault(); event.returnValue = ""; } };
    const navigation = (window as unknown as { navigation?: EventTarget }).navigation;
    const onNavigate = (event: Event) => {
      const current = event as NavigationEvent;
      if (permittedNavigation || current.defaultPrevented || current.navigationType !== "traverse" || !current.cancelable || !current.destination?.url) return;
      current.preventDefault(); ask(current.destination.url);
    };
    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", beforeUnload);
    navigation?.addEventListener("navigate", onNavigate);
    return () => { activeGuards.delete(id); document.removeEventListener("click", onClick, true); window.removeEventListener("beforeunload", beforeUnload); navigation?.removeEventListener("navigate", onNavigate); };
  }, [dirty, busy, id]);

  function cancelNavigation() {
    // A completed save may still arrive after Stay/Escape. It must never revive
    // the cancelled destination or discard edits entered after closing.
    navigationRequest.current += 1;
    setDestination(null); setLeaving(false); setError("");
  }
  function leave(target = destination) {
    if (!target) return;
    permittedNavigation = true;
    window.location.assign(target);
  }
  async function saveAndLeave() {
    const request = navigationRequest.current;
    const target = destination;
    if (!target || leaving || !save) return;
    if ([...activeGuards].some(guard => guard !== id)) { setOtherDrafts(true); return; }
    setLeaving(true); setError("");
    try {
      const saved = await save();
      if (navigationRequest.current !== request || !dialog.current?.open) return;
      if (saved && ![...activeGuards].some(guard => guard !== id)) leave(target);
      else setError("Ändringarna är inte sparade. Stanna kvar och kontrollera formuläret.");
    } catch {
      if (navigationRequest.current === request && dialog.current?.open) setError("Kunde inte spara. Stanna kvar och försök igen.");
    } finally { if (navigationRequest.current === request) setLeaving(false); }
  }
  return <dialog ref={dialog} aria-labelledby={`${id}-unsaved-title`} onCancel={cancelNavigation} onClose={cancelNavigation} className="w-[calc(100%-2rem)] max-w-lg space-y-4 rounded-xl p-5 backdrop:bg-black/50">
    <h2 id={`${id}-unsaved-title`} className="text-lg font-bold">Du har osparade ändringar</h2>
    <p className="text-sm text-stone-600">{save && !otherDrafts ? "Spara innan du lämnar sidan, eller stanna kvar och fortsätt redigera." : "Stanna kvar för att granska och spara dina formulär. Om du lämnar sidan försvinner osparad inmatning och valda filer."}</p>
    {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    <div className="flex flex-wrap gap-2">
      {save && !otherDrafts && <button type="button" disabled={busy || leaving} onClick={() => { void saveAndLeave(); }} className="btn-primary">{busy || leaving ? "Sparar …" : "Spara och fortsätt"}</button>}
      <button type="button" onClick={() => { cancelNavigation(); dialog.current?.close(); }} autoFocus className="btn-secondary">Stanna kvar</button>
      <button type="button" disabled={busy || leaving} onClick={() => leave()} className="btn-secondary">Lämna utan att spara</button>
    </div>
  </dialog>;
}
