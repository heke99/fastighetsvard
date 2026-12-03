"use client";

import Link from "next/link";
import { authorizationUnavailable } from "@/lib/auth-status";

export function PageLoading() {
  return <div role="status" aria-live="polite" className="mx-auto w-full max-w-5xl space-y-4 p-5">
    <p className="font-medium text-stone-600">Hämtar uppgifter …</p>
    <div aria-hidden="true" className="space-y-3 motion-safe:animate-pulse">
      <div className="h-8 w-2/3 rounded-lg bg-stone-200" />
      <div className="h-28 rounded-xl bg-stone-100" />
      <div className="h-28 rounded-xl bg-stone-100" />
    </div>
  </div>;
}

export function SessionUnavailable() {
  return <section role="alert" className="card mx-auto my-8 w-full max-w-xl space-y-4 p-6">
    <h1 className="text-xl font-bold">Behörigheten kunde inte verifieras</h1>
    <p className="text-stone-600">Ett tillfälligt avbrott hindrade kontrollen. Försök igen om en stund.</p>
    <button type="button" className="btn-primary" onClick={() => window.location.reload()}>Försök igen</button>
  </section>;
}

export function PageError({ reset, homeHref = "/", error }: { reset: () => void; homeHref?: string; error: Error & { digest?: string } }) {
  if (error.digest === authorizationUnavailable) return <SessionUnavailable />;
  return <section role="alert" className="card mx-auto my-8 max-w-xl space-y-4 p-6">
    <h1 className="text-xl font-bold">Sidan kunde inte hämtas</h1>
    <p className="text-stone-600">Försök igen. Om du nyss skickade ett formulär, kontrollera först om uppgifterna redan har sparats innan du skickar på nytt.</p>
    <div className="flex flex-wrap gap-3"><button type="button" onClick={reset} className="btn-primary">Försök igen</button><Link href={homeHref} className="btn-secondary">Till översikten</Link></div>
    {error.digest && <p className="text-xs text-stone-500">Referens: {error.digest}</p>}
  </section>;
}
