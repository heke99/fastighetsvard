"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useTransition, type ComponentProps, type ReactNode } from "react";

type Navigation = {
  pending: boolean;
  navigate: (href: string, scroll: boolean) => void;
};

const SearchContext = createContext<Navigation | null>(null);

export function ListingNavigation({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const target = useRef<string | null>(null);
  const focus = useRef<string | null>(null);

  function navigate(href: string, scroll: boolean) {
    if (pending && href === target.current) return;
    target.current = href;
    const active = document.activeElement;
    focus.current = active?.matches(":focus-visible") ? active.id || "listing-results" : null;
    startTransition(() => router.push(href, { scroll }));
  }

  useEffect(() => {
    if (pending) return;
    // A changed filter can replace the focused input or remove the link itself.
    if (focus.current && document.activeElement === document.body) {
      const element = document.getElementById(focus.current) ?? document.getElementById("listing-results");
      element?.focus({ preventScroll: true });
    }
    focus.current = null;
    target.current = null;
  }, [pending]);

  return (
    <SearchContext.Provider value={{ pending, navigate }}>
      <div role="status" className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center">
        {pending && <span className="rounded-full bg-brand-900 px-4 py-2 text-sm text-white shadow">Söker …</span>}
      </div>
      <div className="grid gap-8 lg:grid-cols-[300px_minmax(0,1fr)]">{children}</div>
    </SearchContext.Provider>
  );
}

export function ListingResults({ children }: { children: ReactNode }) {
  const { pending } = useContext(SearchContext)!;
  return <section id="listing-results" tabIndex={-1} aria-label="Sökresultat" aria-busy={pending} className="min-w-0">{children}</section>;
}

export function ListingForm({ action, children, sort = false }: { action: string; children: ReactNode; sort?: boolean }) {
  const { pending, navigate } = useContext(SearchContext)!;
  return (
    <form
      id={sort ? "listing-sort" : "listing-filters"}
      action={action}
      method="get"
      className={sort ? "flex max-w-full flex-wrap items-center gap-2" : "card space-y-4 p-4"}
      onSubmit={(event) => {
        event.preventDefault();
        const params = new URLSearchParams();
        for (const [name, value] of new FormData(event.currentTarget)) {
          if (typeof value === "string" && value) params.append(name, value);
        }
        navigate(params.size ? `${action}?${params}` : action, false);
      }}
    >
      {children}
      {sort ? (
        <button id="submit-sort" type="submit" className="btn-secondary py-1.5" aria-busy={pending}>Sortera</button>
      ) : (
        <div className="flex gap-2">
          <button id="submit-filters" type="submit" className="btn-primary flex-1" aria-busy={pending}>Filtrera</button>
          <ListingLink href={action} resetFilters className="btn-secondary">Rensa</ListingLink>
        </div>
      )}
    </form>
  );
}

export function ListingLink({ href, resetFilters, ...props }: Omit<ComponentProps<typeof Link>, "href"> & { href: string; resetFilters?: boolean }) {
  const { navigate } = useContext(SearchContext)!;
  return (
    <Link
      {...props}
      href={href}
      prefetch={false}
      onNavigate={(event) => {
        event.preventDefault();
        if (resetFilters) {
          // A reset on the unfiltered URL keeps the same form mounted.
          for (const id of ["listing-filters", "listing-sort"]) {
            const form = document.getElementById(id);
            if (form instanceof HTMLFormElement) {
              form.reset();
              form.dispatchEvent(new Event("input", { bubbles: true }));
            }
          }
        }
        navigate(href, true);
      }}
    />
  );
}
