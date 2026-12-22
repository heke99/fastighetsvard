"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

interface PortalItem {
  href: string;
  label: string;
  exact?: boolean;
  tenantOnly?: boolean;
}

const items: PortalItem[] = [
  { href: "/mina-sidor", label: "Översikt", exact: true },
  { href: "/mina-sidor/ansokningar", label: "Mina ansökningar" },
  { href: "/mina-sidor/visningar", label: "Mina visningar" },
  { href: "/lediga-bostader", label: "Sök bostad" },
  { href: "/mina-sidor/favoriter", label: "Mina favoriter" },
  { href: "/mina-sidor/bevakningar", label: "Sparade sökningar" },
  { href: "/mina-sidor/boende", label: "Mitt boende", tenantOnly: true },
  { href: "/mina-sidor/avtal", label: "Mina avtal" },
  { href: "/mina-sidor/fakturor", label: "Mina fakturor" },
  { href: "/mina-sidor/felanmalan", label: "Mina felanmälningar" },
  { href: "/mina-sidor/dokument", label: "Dokument" },
  { href: "/mina-sidor/meddelanden", label: "Meddelanden" },
  { href: "/mina-sidor/profil", label: "Min profil" },
];

export function PortalNav({ isTenant, upcoming = false, former = false, unreadCount = 0 }: { isTenant: boolean; upcoming?: boolean; former?: boolean; unreadCount?: number }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const visibleItems = items.filter((item) => !item.tenantOnly || isTenant);
  const searchPaths = ["/mina-sidor/ansokningar", "/mina-sidor/visningar", "/lediga-bostader", "/mina-sidor/favoriter", "/mina-sidor/bevakningar"];
  const searchItems = visibleItems.filter(item => searchPaths.includes(item.href));
  const rentalPaths = ["/mina-sidor/boende", "/mina-sidor/avtal", "/mina-sidor/fakturor", "/mina-sidor/felanmalan", "/mina-sidor/dokument"];
  const rentalItems = visibleItems.filter(item => rentalPaths.includes(item.href));
  const accountItems = visibleItems.filter(item => !item.exact && !searchPaths.includes(item.href) && !rentalPaths.includes(item.href));
  const groups = [
    { title: isTenant ? "Mitt boende" : upcoming ? "Inför inflyttning" : former ? "Boendehistorik" : "Avtal och handlingar", items: rentalItems },
    { title: "Mitt konto", items: accountItems },
    { title: "Sök bostad", items: searchItems },
  ];
  if (!isTenant && !upcoming && !former) groups.reverse();

  useEffect(() => { setMobileOpen(false); }, [pathname]);

  return (
    <nav
      aria-label="Mina sidor"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !mobileOpen) return;
        event.preventDefault();
        setMobileOpen(false);
        menuButton.current?.focus();
      }}
    >
        <nav aria-label="Snabbnavigation" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 gap-1 border-t border-stone-200 bg-white px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-lg lg:hidden">
          {(isTenant ? [
            { href: "/mina-sidor", label: "Hem", exact: true },
            { href: "/mina-sidor/felanmalan", label: "Ärenden" },
            { href: "/mina-sidor/meddelanden", label: "Inkorg" },
            { href: "/mina-sidor/profil", label: "Profil" },
          ] : [
            { href: "/mina-sidor", label: "Hem", exact: true },
            upcoming || former ? {href: "/mina-sidor/avtal", label: "Avtal"} : { href: "/lediga-bostader", label: "Bostäder" },
            upcoming || former ? {href: "/mina-sidor/dokument", label: "Dokument"} : { href: "/mina-sidor/ansokningar", label: "Ansökningar" },
            { href: "/mina-sidor/meddelanden", label: "Inkorg" },
          ]).map(item => {
            const active = pathname === item.href || (!item.exact && pathname.startsWith(item.href + "/"));
            return <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={`flex min-h-12 min-w-0 flex-wrap items-center justify-center gap-1 rounded-md px-1 text-center [overflow-wrap:anywhere] text-xs font-semibold ${active ? "bg-brand-100 text-brand-800" : "text-stone-700"}`}>{item.label}{item.href.endsWith("/meddelanden") && unreadCount > 0 && <span className="rounded-full bg-brand-700 px-1.5 py-0.5 text-white" aria-label={`${unreadCount} olästa`}>{unreadCount > 99 ? "99+" : unreadCount}</span>}</Link>;
          })}
        </nav>
      <button
        ref={menuButton}
        type="button"
        className="btn-secondary w-full justify-between lg:hidden"
        aria-expanded={mobileOpen}
        aria-controls="mina-sidor-navigation"
        onClick={() => setMobileOpen((open) => !open)}
      >
        Meny för Mina sidor
        <span aria-hidden="true">{mobileOpen ? "−" : "+"}</span>
      </button>
      <div
        id="mina-sidor-navigation"
        className={`card mt-2 divide-y divide-stone-100 overflow-hidden lg:sticky lg:top-24 lg:mt-0 lg:block ${mobileOpen ? "block max-h-[60vh] overflow-y-auto lg:max-h-none" : "hidden"}`}
      >
        <ul>{visibleItems.filter(item => item.exact).map(renderItem)}</ul>
        {groups.map(group => (
          <section key={group.title} className="py-2">
            <h2 className="px-4 pb-1 text-xs font-semibold uppercase tracking-wide text-stone-600">{group.title}</h2>
            <ul>{group.items.map(renderItem)}</ul>
          </section>
        ))}
        <form action="/api/auth/logout" method="POST">
          <button type="submit" className="block min-h-11 w-full px-4 py-2.5 text-left text-sm font-medium text-red-700 hover:bg-red-50">Logga ut</button>
        </form>
      </div>
    </nav>
  );

  function renderItem(item: PortalItem) {
          const active = item.exact ? pathname === item.href : (pathname === item.href || pathname.startsWith(item.href + "/"));
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                onClick={() => {
                  setMobileOpen(false);
                  if (active) menuButton.current?.focus();
                }}
                className={`flex min-h-11 items-center px-4 py-2.5 text-sm font-medium transition ${
                  active
                    ? "border-l-4 border-brand-700 bg-brand-50 pl-3 text-brand-800"
                    : "text-stone-700 hover:bg-stone-50"
                }`}
              >
                {item.label}
                {item.href.endsWith("/meddelanden") && unreadCount > 0 && <span className="ml-auto rounded-full bg-brand-700 px-2 py-0.5 text-xs text-white" aria-label={`${unreadCount} olästa`}>{unreadCount > 99 ? "99+" : unreadCount}</span>}
              </Link>
            </li>
          );
  }
}
