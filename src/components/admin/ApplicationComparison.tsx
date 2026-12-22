"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { ApplicationStatusBadge } from "@/components/StatusBadges";
import type { ApplicationStatus } from "@/lib/database-types";
import { employmentLabel } from "@/lib/application-progress";

export type ComparableApplication = {
  id: string; name: string; listing: string; href: string; status: ApplicationStatus;
  monthlyIncome: number | null; employment: string | null; submittedDate: string;
};

export function ApplicationComparison({ applications }: { applications: ComparableApplication[] }) {
  return <PageComparison key={JSON.stringify(applications.map(application => application.id))} applications={applications} />;
}

function PageComparison({ applications }: { applications: ComparableApplication[] }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [shown, setShown] = useState<string[]>([]);
  const result = useRef<HTMLHeadingElement>(null);
  const visible = applications.filter(application => shown.includes(application.id));
  if (applications.length < 2) return null;
  return <section className="card space-y-4 p-5" aria-label="Jämför ansökningar">
    <button type="button" aria-expanded={open} className="btn-secondary" onClick={() => setOpen(value => !value)}>{open ? "Stäng jämförelsen" : "Jämför ansökningar på den här sidan"}</button>
    {open && <>
      <p className="text-sm text-stone-600">Välj två till fyra ansökningar ur det aktuella urvalet. Jämförelsen visar redan behöriga uppgifter och ger ingen automatisk rangordning.</p>
      <fieldset className="grid gap-2 sm:grid-cols-2"><legend className="mb-2 font-medium">Välj ansökningar ({selected.length}/4)</legend>{applications.map(application => <label key={application.id} className="flex min-h-11 min-w-0 items-start gap-2 rounded-lg border border-stone-200 p-3 text-sm"><input type="checkbox" checked={selected.includes(application.id)} disabled={selected.length >= 4 && !selected.includes(application.id)} onChange={event => { const checked = event.target.checked; setShown([]); setSelected(previous => checked ? [...previous, application.id] : previous.filter(id => id !== application.id)); }} className="mt-0.5 h-5 w-5 shrink-0" /><span className="min-w-0 [overflow-wrap:anywhere]"><span className="font-medium">{application.name}</span><span className="block text-stone-600">{application.listing}</span><span className="block text-xs">Ansökningsreferens: {application.id}</span></span></label>)}</fieldset>
      <button type="button" disabled={selected.length < 2} className="btn-primary" onClick={() => { setShown(selected); requestAnimationFrame(() => result.current?.focus()); }}>Visa jämförelse ({selected.length})</button>
      {visible.length >= 2 && <div className="space-y-3"><h2 ref={result} tabIndex={-1} className="font-semibold">Jämförelse av {visible.length} ansökningar</h2><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{visible.map(application => <article key={application.id} className="min-w-0 space-y-3 rounded-lg border border-stone-200 p-4 [overflow-wrap:anywhere]"><h3 className="font-semibold">{application.name}</h3><p className="text-xs">Ansökningsreferens: {application.id}</p><ApplicationStatusBadge status={application.status} /><dl className="space-y-3 text-sm"><div><dt className="font-medium">Annons</dt><dd>{application.listing}</dd></div><div><dt className="font-medium">Månadsinkomst före skatt</dt><dd>{application.monthlyIncome === null ? "Uppgift saknas" : `${application.monthlyIncome.toLocaleString("sv-SE")} kr`}</dd></div><div><dt className="font-medium">Sysselsättning</dt><dd>{employmentLabel(application.employment)}</dd></div><div><dt className="font-medium">Inskickad</dt><dd>{application.submittedDate}</dd></div></dl><Link href={application.href} className="inline-flex min-h-11 items-center text-brand-700 underline">Granska ansökan</Link></article>)}</div></div>}
    </>}
  </section>;
}
