import { reportSelection } from "@/lib/report-selection";
import { RENTAL_OCCUPANCY_DEFINITION } from "@/lib/rental-occupancy";
import { QueryForm } from "@/components/QueryForm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { formatInvoiceAmount } from "@/lib/invoice-money";
import { AdminPagination } from "@/components/admin/AdminPagination";
import { getReportWorkspace } from "@/lib/repositories/report-workspace";
import { buildReportMeasures, isSnapshotMetric, parseReportFilters, reportHref, reportQuery, reportStatusLabel, REPORT_METRICS, REPORT_UNIT_TYPES, type ReportMeasure, type ReportRow, type ReportSnapshot } from "@/lib/report-workspace";
import { ReportPropertyPicker } from "./ReportPropertyPicker";

export const metadata = { title: "Admin – Rapporter" };
const number = (value: number) => new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 1 }).format(value);
const measureValue = (measure: ReportMeasure, value: number) => measure.format === "money" ? formatInvoiceAmount(value, measure.currency ?? "SEK") : `${number(value)}${measure.format === "percent" ? " %" : ""}`;
function operationHref(row: ReportRow, user: CurrentUser) {
  type Target = [Parameters<typeof hasPermission>[1], string];
  const targets: Partial<Record<ReportRow["kind"], Target>> = {
    units: ["units", `/admin/objekt?objekt=${encodeURIComponent(row.id)}`],
    occupancy: ["units", `/admin/objekt?objekt=${encodeURIComponent(row.id)}`],
    applications: ["applications", `/admin/ansokningar/${encodeURIComponent(row.id)}`],
    maintenance: ["maintenance", `/admin/felanmalan?arende=${encodeURIComponent(row.id)}`],
    work_orders: ["workorders", `/admin/arbetsorder?order=${encodeURIComponent(row.id)}`],
    listings: ["listings", `/admin/annonser/${encodeURIComponent(row.id)}`],
    invoices: ["invoices", `/admin/fakturor?faktura=${encodeURIComponent(row.id)}`],
    ...(row.contract_id ? { move_ins: ["contracts", `/admin/avtal?avtal=${encodeURIComponent(row.contract_id)}`] as Target, terminations: ["contracts", `/admin/avtal?avtal=${encodeURIComponent(row.contract_id)}`] as Target } : {}),
  };
  const target = targets[row.kind];
  return target && hasPermission(user.permissions, target[0], "read") ? target[1] : null;
}

export default async function AdminReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId || !hasPermission(user.permissions, "reports", "read")) redirect("/admin");
  const { filters, errors } = parseReportFilters(await searchParams);
  let snapshot: ReportSnapshot | null = null;
  if (!errors.length) { try { snapshot = await getReportWorkspace(filters); } catch (error) { errors.push(error instanceof Error ? error.message : "Rapporten kunde inte hämtas."); } }
  const measures = snapshot ? buildReportMeasures(snapshot) : [];
  const overview = reportHref(filters, { metric: undefined, status: "", currency: "", period: "current" });
  const selectedPeriod = filters.period === "previous" && snapshot ? `${snapshot.previousFrom}–${snapshot.previousTo}` : `${filters.from}–${filters.to}`;
  return <div className="space-y-6">
    <header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">Rapporter</h1>
      {snapshot && hasPermission(user.permissions, "reports", "export") && <a href={`/admin/rapporter/export?${new URLSearchParams({ ...reportQuery(filters), urval: reportSelection(filters, snapshot) })}`} className="btn-secondary" download>{filters.metric ? "Exportera hela underlaget CSV" : "Exportera rapportöversikt CSV"}</a>}
    </header>
    <QueryForm key={JSON.stringify(filters)} className="card space-y-4 p-5" aria-label="Rapportfilter">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><div><label htmlFor="report-from" className="label">Från och med</label><input id="report-from" name="fran" type="date" required min="1970-01-01" max="2200-12-31" defaultValue={filters.from} className="input" /></div><div><label htmlFor="report-to" className="label">Till och med</label><input id="report-to" name="till" type="date" required min="1970-01-01" max="2200-12-31" defaultValue={filters.to} className="input" /></div>
        <ReportPropertyPicker key={filters.propertyId} initial={snapshot?.property ?? (filters.propertyId ? { id: filters.propertyId, name: "Vald fastighet" } : null)} />
        <div><label htmlFor="report-unit-type" className="label">Objektstyp</label><select id="report-unit-type" name="typ" defaultValue={filters.unitType} className="input"><option value="">Alla objektstyper</option>{Object.entries(REPORT_UNIT_TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
      </div>
      <div className="flex flex-wrap items-end gap-3"><div><label htmlFor="report-compare" className="label">Jämför med</label><select id="report-compare" name="jamfor" defaultValue={filters.compare ? "foregaende" : "ingen"} className="input"><option value="foregaende">Föregående lika långa period</option><option value="ingen">Ingen jämförelse</option></select></div><button type="submit" className="btn-primary">Visa rapport</button><Link href="/admin/rapporter" className="btn-secondary">Återställ filter</Link></div>
    </QueryForm>
    {errors.length > 0 && <div role="alert" className="card space-y-2 border-red-200 p-5 text-red-800">{errors.map(error => <p key={error}>{error}</p>)}<p>Ändra urvalet ovan och välj Visa rapport.</p></div>}
    {snapshot && <>
      <section className="space-y-2 text-sm text-stone-700" aria-label="Rapportens urval"><p><strong>Period:</strong> {snapshot.from}–{snapshot.to} ({snapshot.days} kalenderdagar, svensk tid). {snapshot.property ? snapshot.property.name : "Alla fastigheter"} · {filters.unitType ? REPORT_UNIT_TYPES[filters.unitType as keyof typeof REPORT_UNIT_TYPES] : "Alla objektstyper"}.</p>
        {filters.compare && <p><strong>Jämförelse:</strong> {snapshot.previousFrom}–{snapshot.previousTo}, samma antal kalenderdagar.</p>}
        <p><strong>Avtalsbeläggningens referensdag:</strong> {snapshot.occupancyReferenceDay} (svensk tid). {RENTAL_OCCUPANCY_DEFINITION}</p>
        <p>Objektbeståndet visar dagens status. Periodmåtten avser poster skapade, inflyttningar slutförda, uppsägningar registrerade eller fakturor daterade under perioden. Status, rapporterade kostnader och fakturasaldon är aktuella vid hämtningen; de visar inte hur läget såg ut historiskt.</p>
      </section>
      {filters.metric ? <section className="space-y-4" aria-labelledby="report-detail-title">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 id="report-detail-title" className="text-xl font-semibold">Underlag: {REPORT_METRICS[filters.metric]}</h2><p className="mt-1 text-sm text-stone-600">{isSnapshotMetric(filters.metric) ? `Aktuellt bestånd · Referensdag ${snapshot.occupancyReferenceDay}` : selectedPeriod}{filters.status ? ` · ${reportStatusLabel(filters.metric, filters.status)}` : ""}{filters.currency ? ` · ${filters.currency}` : ""} · {snapshot.total} poster.</p></div><Link href={overview} className="btn-secondary">Till rapportöversikten</Link></div>
        {snapshot.rows.length ? <ul className="grid gap-3 lg:grid-cols-2">{snapshot.rows.map(row => { const href = operationHref(row, user); return <li key={row.id} className="card min-w-0 space-y-2 p-4"><div className="flex flex-wrap justify-between gap-2"><h3 className="break-all font-semibold">{REPORT_METRICS[row.kind]} #{row.number}</h3><span className="badge bg-stone-100 text-stone-800">{reportStatusLabel(row.kind, row.status)}</span></div><p className="break-words text-sm">{row.property_name ?? "Fastighet ej angiven"}{row.unit_number ? ` · Objekt ${row.unit_number}` : ""}{row.unit_type ? ` · ${REPORT_UNIT_TYPES[row.unit_type as keyof typeof REPORT_UNIT_TYPES] ?? "Annan objektstyp"}` : ""}</p>{row.day && <p className="text-sm text-stone-600">Rapportdatum: {row.day}</p>}
          {row.currency && <p className="text-sm">{isSnapshotMetric(row.kind) ? "Hyra" : row.credit ? "Kredit" : "Belopp"}: {formatInvoiceAmount(row.amount, row.currency)}{row.kind === "invoices" ? ` · Inbetalt netto: ${formatInvoiceAmount(row.paid, row.currency)}` : ""}{row.overdue ? ` · Förfallet saldo: ${formatInvoiceAmount(row.overdue_balance, row.currency)}` : ""}</p>}
          {href && <Link href={href} className="btn-secondary">Öppna posten</Link>}
        </li>; })}</ul> : <div className="card space-y-3 p-6"><p>Inga poster finns i det här urvalet{filters.page > 1 ? " på denna sida" : ""}.</p><Link href={filters.page > 1 ? reportHref(filters) : overview} className="btn-secondary">{filters.page > 1 ? "Till första sidan" : "Till rapportöversikten"}</Link></div>}
        <AdminPagination page={filters.page} total={snapshot.total} query={reportQuery(filters)} />
      </section> : <div className="grid gap-5 xl:grid-cols-2">{[...new Set(measures.map(measure => measure.section))].map(section => <section key={section} aria-label={section} className="card min-w-0 p-5"><h2 className="text-lg font-semibold">{section}</h2><p className="mt-1 text-xs text-stone-600">Klicka på en siffra för att se vilka uppgifter som ligger bakom den, med samma filter.</p><dl className="mt-3 divide-y divide-stone-200">{measures.filter(measure => measure.section === section).map(measure => <div key={measure.key} className="space-y-1 py-3"><dt className="text-sm font-medium">{measure.label}</dt><dd className="flex flex-wrap items-center gap-x-4 gap-y-1"><Link className="inline-flex min-h-11 min-w-11 items-center break-all text-lg font-semibold text-brand-800 underline" aria-label={`Visa underlag: ${measure.label}, ${measureValue(measure, measure.current)}`} href={reportHref(filters, { metric: measure.metric, status: measure.status ?? "", currency: measure.currency ?? "", period: isSnapshotMetric(measure.metric) ? "snapshot" : "current" })}>{measureValue(measure, measure.current)}</Link>
          {filters.compare && measure.previous !== null && <span className="flex flex-wrap items-center gap-2 text-sm text-stone-600">Tidigare <Link className="inline-flex min-h-11 min-w-11 items-center underline" aria-label={`Visa föregående underlag: ${measure.label}, ${measureValue(measure, measure.previous)}`} href={reportHref(filters, { metric: measure.metric, status: measure.status ?? "", currency: measure.currency ?? "", period: "previous" })}>{measureValue(measure, measure.previous)}</Link><span>· Skillnad {measure.current - measure.previous > 0 ? "+" : ""}{measureValue(measure, measure.current - measure.previous)}</span></span>}
        </dd></div>)}</dl></section>)}</div>}
    </>}
  </div>;
}
