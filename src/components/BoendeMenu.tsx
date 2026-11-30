"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

const links = [
  { href: "/boenderegler", label: "Boenderegler" },
  { href: "/intresseanmalan", label: "Intresseanmälan" },
  { href: "/felanmalan", label: "Felanmälan" },
];

export function BoendeMenu({ pathname, mobile = false, onNavigate }: { pathname: string; mobile?: boolean; onNavigate?: () => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = mobile ? "boende-mobile" : "boende-desktop";
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  return (
    <div ref={root} className="relative" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDown={event => { if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); button.current?.focus(); } }}>
      <button ref={button} type="button" aria-expanded={open} aria-controls={id}
        className={"flex min-h-11 items-center gap-2 rounded-md px-3 py-2 text-sm font-medium hover:bg-stone-100 " + (links.some(item => item.href === pathname) ? "bg-brand-50 text-brand-800" : "text-stone-700") + (mobile ? " w-full justify-between" : "")}
        onClick={() => setOpen(value => !value)}>
        Boende <span aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      <ul id={id} hidden={!open} className={mobile ? "space-y-1 border-l border-stone-200 pl-3" : "absolute left-0 top-full z-50 mt-1 w-56 rounded-xl border border-stone-200 bg-white py-2 shadow-lg"}>
        {links.map(item => <li key={item.href}><Link href={item.href} aria-current={item.href === pathname ? "page" : undefined}
          className="flex min-h-11 items-center px-4 py-2 text-sm text-stone-700 hover:bg-brand-50 hover:text-brand-800"
          onClick={() => { setOpen(false); if (pathname === item.href) button.current?.focus(); onNavigate?.(); }}>{item.label}</Link></li>)}
      </ul>
    </div>
  );
}
