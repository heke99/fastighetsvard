import Link from "next/link";
import { RENTAL_OCCUPANCY_DEFINITION, rentalOccupancyRate, type RentalOccupancySummary } from "@/lib/rental-occupancy";
import { REPORT_UNIT_TYPES } from "@/lib/report-workspace";

export function RentalOccupancy({ summary }: { summary: RentalOccupancySummary }) {
  const rate = new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 1 }).format(rentalOccupancyRate(summary.occupied, summary.eligible));
  const href = (status = "") => `/admin/rapporter?${new URLSearchParams({ matt: "occupancy", period: "snapshot", ...(summary.property ? { fastighet: summary.property.id } : {}), ...(summary.unitType ? { typ: summary.unitType } : {}), ...(status ? { status } : {}) })}`;
  return <section className="card space-y-3 p-5" aria-labelledby="rental-occupancy-title">
    <h2 id="rental-occupancy-title" className="font-semibold">Aktuell avtalsbeläggning</h2>
    <p className="text-sm text-stone-600">Referensdag: {summary.referenceDay} (svensk tid) · {summary.property?.name ?? "Alla fastigheter"} · {summary.unitType ? REPORT_UNIT_TYPES[summary.unitType as keyof typeof REPORT_UNIT_TYPES] ?? "Vald objektstyp" : "Alla hyresobjektstyper"}.</p>
    <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[{ label: "Avtalsbeläggning", value: `${rate} %`, status: "OCCUPIED" }, { label: "Objekt med aktuellt avtal", value: summary.occupied, status: "OCCUPIED" }, { label: "Hyresbeståndets objekt", value: summary.eligible, status: "" }, { label: "Tillgängliga utan aktuellt avtal", value: summary.available, status: "AVAILABLE" }].map(item => <div key={item.label} className="rounded-lg border p-3"><dt className="text-sm text-stone-600">{item.label}</dt><dd><Link className="min-w-11 inline-flex min-h-11 items-center text-2xl font-bold underline" href={href(item.status)} aria-label={`Visa underlag: ${item.label}, ${item.value}`}>{item.value}</Link></dd></div>)}
    </dl>
    <details className="text-sm text-stone-600"><summary className="cursor-pointer py-2 font-medium">Definition och avgränsning</summary><p>{RENTAL_OCCUPANCY_DEFINITION}</p></details>
  </section>;
}
