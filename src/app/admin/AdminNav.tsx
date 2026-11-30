"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { hasPermission, type Action, type Resource } from "@/lib/permissions";
import { adminWorkspace } from "@/lib/admin-workspace";

interface NavItem {
  href: string;
  label: string;
  permission?: { resource: Resource; action: Action };
}

const groups: { title: string; items: NavItem[] }[] = [
  {
    title: "Översikt",
    items: [{ href: "/admin", label: "Översikt" }, { href: "/admin/sok", label: "Sök" }],
  },
  {
    title: "Fastigheter",
    items: [
      { href: "/admin/fastigheter", label: "Fastigheter", permission: { resource: "properties", action: "read" } },
      { href: "/admin/objekt", label: "Objekt", permission: { resource: "units", action: "read" } },
      { href: "/admin/annonser", label: "Annonser", permission: { resource: "listings", action: "read" } },
    ],
  },
  {
    title: "Uthyrning",
    items: [
      { href: "/admin/hyresgaster", label: "Hyresgäster & personer", permission: { resource: "persons", action: "read" } },
      { href: "/admin/intresseanmalningar", label: "Intresseanmälningar", permission: { resource: "applications", action: "read" } },
      { href: "/admin/ansokningar", label: "Ansökningar", permission: { resource: "applications", action: "read" } },
      { href: "/admin/visningar", label: "Visningar", permission: { resource: "viewings", action: "read" } },
      { href: "/admin/avtal", label: "Avtal", permission: { resource: "contracts", action: "read" } },
      { href: "/admin/uppsagningar", label: "Uppsägningar", permission: { resource: "terminations", action: "read" } },
    ],
  },
  {
    title: "Ekonomi",
    items: [
      { href: "/admin/fakturor", label: "Fakturor", permission: { resource: "invoices", action: "read" } },
    ],
  },
  {
    title: "Förvaltning",
    items: [
      { href: "/admin/felanmalan", label: "Felanmälningar", permission: { resource: "maintenance", action: "read" } },
      { href: "/admin/arbetsorder", label: "Arbetsorder", permission: { resource: "workorders", action: "read" } },
      { href: "/admin/meddelanden", label: "Meddelanden", permission: { resource: "messages", action: "read" } },
      { href: "/admin/entreprenorer", label: "Entreprenörer", permission: { resource: "suppliers", action: "read" } },
    ],
  },
  {
    title: "Systeminställningar",
    items: [
      { href: "/admin/installningar", label: "Inställningsöversikt" },
      { href: "/admin/integrationer", label: "Integrationer & synk", permission: { resource: "integrations", action: "read" } },
      { href: "/admin/webhooks", label: "Webhooks", permission: { resource: "webhooks", action: "read" } },
      { href: "/admin/api-nycklar", label: "API-nycklar", permission: { resource: "apikeys", action: "read" } },
      { href: "/admin/anvandare", label: "Användare & roller", permission: { resource: "users", action: "read" } },
      { href: "/admin/rapporter", label: "Rapporter", permission: { resource: "reports", action: "read" } },
      { href: "/admin/revisionslogg", label: "Revisionslogg", permission: { resource: "audit", action: "read" } },
    ],
  },
];

export function AdminNav({ permissions, roleSlugs = [], counts = {} }: { permissions: string[]; roleSlugs?: string[]; counts?: Record<string, number> }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [compact, setCompact] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menuPanel = useRef<HTMLDivElement>(null);
  const workspace = adminWorkspace(roleSlugs);
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    try { setCompact(localStorage.getItem("faddebo-admin-nav-compact") === "true"); } catch { /* Optional preference. */ }
  }, []);
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1024px)");
    const updateViewport = () => {
      setOpen(false);
      if (!desktop.matches && menuPanel.current?.contains(document.activeElement)) menuButton.current?.focus();
    };
    desktop.addEventListener("change", updateViewport);
    return () => desktop.removeEventListener("change", updateViewport);
  }, []);
  const visibleGroups = groups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) => !item.permission || hasPermission(permissions, item.permission.resource, item.permission.action)
      ),
    }))
    .filter((group) => group.items.length > 0 && (group.title !== "Systeminställningar" || group.items.some(item => item.permission)))
    .sort((a, b) => {
      const order = workspace === "operations" ? ["Översikt", "Förvaltning", "Fastigheter", "Uthyrning", "Ekonomi", "Systeminställningar"]
        : workspace === "finance" ? ["Översikt", "Ekonomi", "Uthyrning", "Fastigheter", "Förvaltning", "Systeminställningar"]
        : workspace === "leasing" ? ["Översikt", "Uthyrning", "Fastigheter", "Förvaltning", "Ekonomi", "Systeminställningar"]
        : ["Översikt", "Fastigheter", "Uthyrning", "Förvaltning", "Ekonomi", "Systeminställningar"];
      return order.indexOf(a.title) - order.indexOf(b.title);
    });

  const nav = (
    <nav aria-label="Adminmeny" className={`w-full space-y-5 p-4 ${compact ? "lg:px-2" : ""}`}>
      {visibleGroups.map((group) => (
        <div key={group.title}>
          <h2 className={`mb-1.5 px-2 text-xs font-semibold uppercase tracking-wider text-stone-600 ${compact ? "lg:sr-only" : ""}`}>
            {group.title}
          </h2>
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active =
                item.href === "/admin" ? pathname === "/admin" : (pathname === item.href || pathname.startsWith(item.href + "/"));
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    title={compact ? item.label : undefined}
                    onClick={() => { if (open) menuButton.current?.focus(); setOpen(false); }}
                    className={`flex min-h-11 items-center rounded-md px-2 py-2 text-sm font-medium transition ${
                      active ? "bg-brand-50 text-brand-800" : "text-stone-600 hover:bg-stone-100"
                    }`}
                  >
                    <span className={compact ? "lg:sr-only" : undefined}>{item.label}</span>
                    {(counts[item.href] ?? 0) > 0 && <span className={`ml-auto rounded-full bg-brand-100 px-2 py-1 text-xs font-semibold text-brand-800 ${compact ? "lg:sr-only" : ""}`}><span className="sr-only">Nya: </span>{counts[item.href]}</span>}
                    {compact && <span aria-hidden="true" className="hidden w-full text-center lg:block">{item.label.slice(0, 2)}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    <div className={`w-full shrink-0 border-b border-stone-200 bg-white lg:border-b-0 lg:border-r ${compact ? "lg:w-20" : "lg:w-60"}`}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          setOpen(false);
          menuButton.current?.focus();
        }
      }}>
      <div className="p-3 lg:hidden">
        <button ref={menuButton} type="button" aria-expanded={open} aria-controls="admin-navigation"
          className="btn-secondary w-full min-h-11 justify-between" onClick={() => setOpen(value => !value)} onKeyDown={event => {
            if (event.key !== "ArrowDown") return;
            event.preventDefault();
            setOpen(true);
            requestAnimationFrame(() => menuPanel.current?.querySelector<HTMLElement>("a[href]")?.focus());
          }}>
          {open ? "Stäng meny" : "Adminmeny"}
          <span aria-hidden="true">{open ? "−" : "+"}</span>
        </button>
      </div>
      <div className="hidden p-2 lg:block"><button type="button" aria-expanded={!compact} aria-label={compact ? "Visa hela adminmenyn" : "Fäll ihop adminmenyn"} className="btn-secondary min-h-11 w-full" onClick={() => {
        setCompact(value => { const next = !value; try { localStorage.setItem("faddebo-admin-nav-compact", String(next)); } catch { /* Optional preference. */ } return next; });
      }}><span aria-hidden="true">{compact ? "»" : "«"}</span>{!compact && <span>Fäll ihop meny</span>}</button></div>
      <div ref={menuPanel} id="admin-navigation" className={open ? "block max-h-[60vh] overflow-y-auto lg:max-h-none lg:overflow-visible" : "hidden lg:block"}>{nav}</div>
    </div>
  );
}
