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
  { href: "/mina-sidor/fakturor", label: "Mina fakturor", tenantOnly: true },
  { href: "/mina-sidor/felanmalan", label: "Felanmälan", tenantOnly: true },
  { href: "/mina-sidor/dokument", label: "Dokument" },
  { href: "/mina-sidor/meddelanden", label: "Meddelanden" },
  { href: "/mina-sidor/profil", label: "Min profil" },
];

export function PortalNav({ isTenant }: { isTenant: boolean }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const visibleItems = items.filter((item) => !item.tenantOnly || isTenant);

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
      <ul
        id="mina-sidor-navigation"
        className={`card mt-2 divide-y divide-stone-100 overflow-hidden lg:sticky lg:top-24 lg:mt-0 lg:block ${mobileOpen ? "block" : "hidden"}`}
      >
        {visibleItems.map((item) => {
          const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                onClick={() => {
                  setMobileOpen(false);
                  if (active) menuButton.current?.focus();
                }}
                className={`block px-4 py-2.5 text-sm font-medium transition ${
                  active
                    ? "border-l-4 border-brand-700 bg-brand-50 pl-3 text-brand-800"
                    : "text-stone-700 hover:bg-stone-50"
                }`}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
        <li>
          <form action="/api/auth/logout" method="POST">
            <button
              type="submit"
              className="block w-full px-4 py-2.5 text-left text-sm font-medium text-red-700 hover:bg-red-50"
            >
              Logga ut
            </button>
          </form>
        </li>
      </ul>
    </nav>
  );
}
