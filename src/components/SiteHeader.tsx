"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { authReturnHref } from "@/lib/auth-return";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Logo } from "./Logo";
import { BoendeMenu } from "./BoendeMenu";

interface HeaderUser {
  name: string;
  isTenant: boolean;
  dashboardHref: "/admin" | "/entreprenor" | "/mina-sidor";
}

const publicNav = [
  { href: "/lediga-bostader", label: "Lediga bostäder" },
  { href: "/lokaler", label: "Lokaler" },
  { href: "/vara-fastigheter", label: "Våra fastigheter" },
  { href: "/kontakt", label: "Kontakt" },
];

const portalNav = [
  { href: "/mina-sidor", label: "Mina sidor" },
  { href: "/mina-sidor/ansokningar", label: "Mina ansökningar" },
  { href: "/mina-sidor/favoriter", label: "Mina favoriter" },
  { href: "/mina-sidor/bevakningar", label: "Sparade sökningar" },
  { href: "/mina-sidor/avtal", label: "Mina avtal" },
  { href: "/mina-sidor/fakturor", label: "Mina fakturor" },
  { href: "/mina-sidor/felanmalan", label: "Mina felanmälningar" },
  { href: "/mina-sidor/meddelanden", label: "Meddelanden" },
  { href: "/mina-sidor/profil", label: "Profil" },
];

function AuthLinks({ close }: { close?: () => void }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const next = ["/logga-in", "/skapa-konto", "/glomt-losenord"].includes(pathname)
    ? search.get("next") : undefined;
  return <>
    <Link href={authReturnHref("/logga-in", next)} onClick={close} className={close ? "btn-secondary w-full" : "btn-secondary"}>Logga in</Link>
    <Link href={authReturnHref("/skapa-konto", next)} onClick={close} className={close ? "btn-primary w-full" : "btn-primary"}>Skapa konto</Link>
  </>;
}

export function SiteHeader({ user }: { user: HeaderUser | null }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const mobileRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const mobileButtonRef = useRef<HTMLButtonElement>(null);
  const userMenuButtonRef = useRef<HTMLButtonElement>(null);

  const closeMobileMenu = useCallback(() => {
    setMobileOpen(false);
    mobileButtonRef.current?.focus();
  }, []);

  // Stäng menyer vid navigering.
  useEffect(() => {
    setMobileOpen(false);
    setUserMenuOpen(false);
  }, [pathname]);

  // Escape stänger mobilmeny; fokusfälla i mobil meny.
  useEffect(() => {
    if (!mobileOpen) return;
    closeButtonRef.current?.focus();
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeMobileMenu();
      }
      if (e.key === "Tab" && mobileRef.current) {
        const focusables = Array.from(mobileRef.current.querySelectorAll<HTMLElement>(
          'a, button, [tabindex]:not([tabindex="-1"])'
        )).filter(element => !element.closest("[hidden], [inert]") && !element.hasAttribute("disabled") && element.getClientRects().length > 0);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    const desktop = window.matchMedia("(min-width: 1280px)");
    function closeOnDesktop(event: MediaQueryListEvent) {
      if (event.matches) setMobileOpen(false);
    }
    desktop.addEventListener("change", closeOnDesktop);
    document.addEventListener("keydown", onKey);
    return () => {
      desktop.removeEventListener("change", closeOnDesktop);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = oldOverflow;
    };
  }, [closeMobileMenu, mobileOpen]);

  // Klick utanför stänger användarmenyn.
  useEffect(() => {
    if (!userMenuOpen) return;
    function onKey(e: KeyboardEvent) {
      if(e.key === "Escape"){ setUserMenuOpen(false); userMenuButtonRef.current?.focus(); }
    }
    function onClick(e: MouseEvent) {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onClick); document.removeEventListener("keydown",onKey); };
  }, [userMenuOpen]);

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
  const accountNav = user
    ? user.dashboardHref === "/admin"
      ? [{ href: "/admin", label: "Administration" }]
      : user.dashboardHref === "/entreprenor"
        ? [{ href: "/entreprenor", label: "Entreprenörsportal" }]
        : portalNav
    : [];

  return (
    <header className="sticky top-0 z-40 border-b border-stone-200 bg-white">
      <a
        href="#huvudinnehall"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-brand-700 focus:px-3 focus:py-2 focus:text-white"
      >
        Hoppa till huvudinnehåll
      </a>
      <div className="mx-auto flex min-h-16 max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 sm:px-6">
        <Logo />

        <nav aria-label="Huvudmeny" className="hidden min-w-0 flex-1 xl:block">
          <ul className="flex flex-wrap items-center justify-center gap-1">
            {publicNav.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={isActive(item.href) ? "page" : undefined}
                  className={`inline-flex min-h-11 items-center rounded-md px-3 py-2 text-sm font-medium transition hover:bg-stone-100 hover:text-brand-800 ${
                    isActive(item.href)
                      ? "bg-brand-50 text-brand-800"
                      : "text-stone-600"
                  }`}
                >
                  {item.label}
                </Link>
              </li>
            ))}
            <li><BoendeMenu pathname={pathname} /></li>
          </ul>
        </nav>

        <div className="hidden min-w-0 max-w-full flex-wrap items-center gap-2 xl:flex">
          {user ? (
            <div
              className="relative"
              ref={userMenuRef}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setUserMenuOpen(false);
              }}
              onKeyDown={(event) => {
                if (event.key !== "Escape" || !userMenuOpen) return;
                event.preventDefault();
                setUserMenuOpen(false);
                userMenuButtonRef.current?.focus();
              }}
            >
              <button
                ref={userMenuButtonRef}
                type="button"
                className="btn-secondary max-w-full"
                aria-expanded={userMenuOpen}
                aria-controls="kontonavigation"
                onClick={() => setUserMenuOpen((o) => !o)}
              >
                <span aria-hidden="true" className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-800">
                  {user.name.charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 max-w-[12rem] [overflow-wrap:anywhere]">{user.name}</span>
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                  <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" />
                </svg>
              </button>
              <nav
                id="kontonavigation"
                aria-label="Kontonavigation"
                hidden={!userMenuOpen}
                className="absolute right-0 mt-2 w-56 rounded-xl border border-stone-200 bg-white py-2 shadow-lg"
              >
                {accountNav.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => {
                      setUserMenuOpen(false);
                      if (pathname === item.href) userMenuButtonRef.current?.focus();
                    }}
                    className="flex min-h-11 items-center px-4 py-2 text-sm text-stone-700 hover:bg-stone-50"
                  >
                    {item.label}
                  </Link>
                ))}
                <form action="/api/auth/logout" method="POST" className="border-t border-stone-100">
                  <button
                    type="submit"
                    className="block min-h-11 w-full px-4 py-2 text-left text-sm text-red-700 hover:bg-red-50"
                  >
                    Logga ut
                  </button>
                </form>
              </nav>
            </div>
          ) : (
            <>
              <Suspense><AuthLinks /></Suspense>
            </>
          )}
        </div>

        <button
          ref={mobileButtonRef}
          type="button"
          className="btn-secondary min-h-11 shrink-0 xl:hidden"
          aria-expanded={mobileOpen}
          aria-controls="mobilmeny"
          onClick={() => setMobileOpen(true)}
        >
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
            <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          Meny
        </button>
      </div>

      {mobileOpen && createPortal(<>
        <div
          className="fixed inset-0 z-50 bg-stone-900/50 xl:hidden"
          onClick={closeMobileMenu}
          aria-hidden="true"
        />
      <div
        id="mobilmeny"
        ref={mobileRef}
        role="dialog"
        aria-modal="true"
        aria-label="Mobilmeny"
        aria-hidden={!mobileOpen}
        className="fixed inset-y-0 right-0 z-50 w-80 min-w-0 max-w-[90vw] overflow-x-hidden overflow-y-auto overscroll-contain bg-white shadow-xl xl:hidden [overflow-wrap:anywhere]"
      >
        <div className="flex items-center justify-between border-b border-stone-200 p-4">
          <span className="text-sm font-semibold text-stone-900">Meny</span>
          <button
            ref={closeButtonRef}
            type="button"
            className="btn-secondary"
            onClick={closeMobileMenu}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            Stäng
          </button>
        </div>
        <nav aria-label="Mobilmeny" className="min-w-0 p-4">
          <ul className="space-y-1">
            {publicNav.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={closeMobileMenu}
                  aria-current={isActive(item.href) ? "page" : undefined}
                  className={`block min-h-11 rounded-md px-3 py-2.5 text-sm font-medium ${
                    isActive(item.href)
                      ? "bg-brand-50 text-brand-800"
                      : "text-stone-700 hover:bg-stone-50"
                  }`}
                >
                  {item.label}
                </Link>
              </li>
            ))}
            <li><BoendeMenu pathname={pathname} mobile onNavigate={closeMobileMenu} /></li>
          </ul>
          <div className="mt-4 border-t border-stone-200 pt-4">
            {user ? (
              <ul className="space-y-1">
                {accountNav.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={closeMobileMenu}
                      className="block min-h-11 rounded-md px-3 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-50"
                    >
                      {item.label}
                    </Link>
                  </li>
                ))}
                <li>
                  <form action="/api/auth/logout" method="POST">
                    <button
                      type="submit"
                      className="block min-h-11 w-full rounded-md px-3 py-2.5 text-left text-sm font-medium text-red-700 hover:bg-red-50"
                    >
                      Logga ut
                    </button>
                  </form>
                </li>
              </ul>
            ) : (
              <div className="flex flex-col gap-2">
                <Suspense><AuthLinks close={closeMobileMenu} /></Suspense>
              </div>
            )}
          </div>
        </nav>
      </div></>, document.body)}
    </header>
  );
}
