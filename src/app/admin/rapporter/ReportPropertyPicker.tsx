"use client";

import { useEffect, useId, useRef, useState } from "react";
type Choice = { id: string; name: string };

export function ReportPropertyPicker({ initial, endpoint = "/api/reports/properties" }: { initial: Choice | null; endpoint?: string }) {
  const id = useId(), container = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState(initial), [query, setQuery] = useState(initial?.name ?? "");
  const [items, setItems] = useState<Choice[]>([]), [total, setTotal] = useState(0), [page, setPage] = useState(1);
  const [open, setOpen] = useState(false), [active, setActive] = useState(-1), [loading, setLoading] = useState(false), [error, setError] = useState("");
  useEffect(() => { input.current?.setCustomValidity(query && !selected ? "Välj en fastighet i sökresultatet eller rensa sökningen." : ""); }, [query, selected]);
  useEffect(() => { if (open && active >= 0) document.getElementById(`${id}-choice-${active}`)?.scrollIntoView({ block: "nearest" }); }, [active, id, open]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timeout = setTimeout(async () => {
      setLoading(true); setError("");
      try {
        const response = await fetch(`${endpoint}?${new URLSearchParams({ q: query, sida: String(page) })}`, { signal: controller.signal });
        if (!response.ok) throw new Error("unavailable");
        const result = await response.json() as { items: Choice[]; total: number };
        if (controller.signal.aborted) return;
        setItems(previous => page === 1 ? result.items : [...previous, ...result.items]); setTotal(result.total);
      } catch { if (!controller.signal.aborted) setError("Fastigheterna kunde inte hämtas. Sök igen."); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }, 200);
    return () => { controller.abort(); clearTimeout(timeout); };
  }, [query, page, open, endpoint]);
  function choose(choice: Choice) { setSelected(choice); setQuery(choice.name); setActive(-1); input.current?.focus(); setOpen(false); }
  return <div ref={container} className="relative min-w-0" onBlur={event => { if (!container.current?.contains(event.relatedTarget as Node | null)) setOpen(false); }}>
    <input type="hidden" name="fastighet" value={selected?.id ?? ""} />
    <label htmlFor={id} className="label">Fastighet</label>
    <div className="flex gap-2"><input ref={input} id={id} type="search" maxLength={120} autoComplete="off" role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={open ? `${id}-choices` : undefined} aria-activedescendant={open && active >= 0 ? `${id}-choice-${active}` : undefined} aria-describedby={`${id}-help`} className="input min-w-0" placeholder="Alla fastigheter – sök på namn" value={query}
      onFocus={() => { setPage(1); setOpen(true); }} onChange={event => { setQuery(event.target.value); setSelected(null); setItems([]); setPage(1); setActive(-1); setOpen(true); }}
      onKeyDown={event => { if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); setActive(value => Math.min(items.length - 1, value + 1)); } else if (event.key === "ArrowUp") { event.preventDefault(); setActive(value => Math.max(0, value - 1)); } else if (event.key === "Escape") { event.preventDefault(); setOpen(false); } else if (event.key === "Enter" && open && active >= 0 && items[active]) { event.preventDefault(); choose(items[active]); } }} />
      {(query || selected) && <button type="button" className="btn-secondary shrink-0" aria-label="Visa alla fastigheter" onClick={() => { setSelected(null); setQuery(""); setPage(1); setOpen(false); setError(""); }}>Rensa</button>}
    </div>
    <p id={`${id}-help`} className="mt-1 text-xs text-stone-600">Sök och välj en fastighet. Tomt fält visar alla.</p>
    {open && <div className="absolute inset-x-0 z-20 mt-1 rounded-lg border border-stone-300 bg-white p-2 shadow-lg">
      {loading && <p role="status" className="p-2 text-sm">Söker fastigheter …</p>}
      {error && <p role="alert" className="p-2 text-sm text-red-800">{error}</p>}
      <ul id={`${id}-choices`} role="listbox" aria-label="Fastigheter" className="max-h-64 overflow-y-auto">{items.map((choice, index) => <li key={choice.id} role="presentation"><button type="button" id={`${id}-choice-${index}`} role="option" aria-selected={selected?.id === choice.id} tabIndex={-1} className={`min-h-11 w-full rounded-md px-3 py-2 text-left text-sm ${active === index ? "bg-brand-100" : "hover:bg-stone-100"}`} onMouseMove={() => setActive(index)} onClick={() => choose(choice)}>{choice.name}</button></li>)}</ul>
      {!loading && !error && !items.length && <p role="status" className="p-2 text-sm">Ingen fastighet matchar sökningen.</p>}
      {items.length > 0 && <p className="p-2 text-xs text-stone-600">Visar {items.length} av {total} träffar.</p>}
      {items.length < total && <button type="button" className="btn-secondary w-full" disabled={loading} onClick={() => setPage(value => value + 1)}>Visa fler fastigheter</button>}
    </div>}
  </div>;
}
