import { QueryForm } from "@/components/QueryForm";
import Link from "next/link";
import { AdminPagination, parseAdminPage } from "@/components/admin/AdminPagination";
import { WorkOrderStatusBadge } from "@/components/StatusBadges";
import { contractorCalendarPeriod } from "@/lib/contractor-calendar";
import { getContractorCalendar } from "@/lib/repositories/contractor-calendar";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { SessionUnavailable } from "@/components/ui/PageFeedback";
import { getContractorWorkspaceUser } from "../access";

export const metadata = { title: "Min arbetskalender" };
export default async function ContractorCalendarPage({ searchParams }: { searchParams: Promise<{ manad?: string; dag?: string; sida?: string | string[] }> }) {
  if (!await getContractorWorkspaceUser()) return <SessionUnavailable />;
  const params = await searchParams;
  const period = contractorCalendarPeriod({ month: params.manad, day: params.dag });
  const page = parseAdminPage(params.sida);
  const calendar = await getContractorCalendar(period.month, period.day || null, page);
  const query = { manad: period.month, ...(period.day ? { dag: period.day } : {}) };
  const monthLabel = new Intl.DateTimeFormat("sv-SE", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${period.month}-01T12:00:00Z`));
  const weekdayLabel = new Intl.DateTimeFormat("sv-SE", { weekday: "long", timeZone: "UTC" });
  return <div className="space-y-6"><header className="space-y-3"><Link href="/entreprenor" className="btn-secondary">Till mina arbetsorder</Link><h1 className="text-2xl font-bold">Min arbetskalender</h1><p className="text-stone-600">Här ser du företagets bokade uppdrag. Alla tider visas i svensk tid. Avvisade och avbrutna uppdrag visas inte i kalendern.</p></header>
    <section className="card space-y-4 p-3 sm:p-5" aria-label={`Kalender ${monthLabel}`}>
      <nav aria-label="Välj kalendermånad" className="flex flex-wrap items-center justify-between gap-2"><Link className="btn-secondary" href={`?manad=${period.previous}`}>Föregående månad</Link><h2 className="text-lg font-semibold capitalize">{monthLabel}</h2><Link className="btn-secondary" href={`?manad=${period.next}`}>Nästa månad</Link></nav>
      <QueryForm key={`${period.month}:${period.day}:${page}`} className="flex flex-wrap items-end gap-2"><div><label htmlFor="calendar-month" className="label">Månad</label><input id="calendar-month" name="manad" type="month" min="1900-01" max="9998-12" defaultValue={period.month} className="input" /></div><button type="submit" className="btn-secondary">Visa månad</button><Link href={`?manad=${period.today.slice(0, 7)}&dag=${period.today}`} className="btn-secondary">Idag</Link></QueryForm>
      <a href="#agenda" className="btn-secondary">{period.day ? "Hoppa till dagens uppdrag" : "Hoppa till månadens uppdrag"}</a>
      <nav className="grid grid-cols-2 gap-2 sm:grid-cols-7 sm:gap-1" aria-label="Välj dag">
        {["Mån", "Tis", "Ons", "Tor", "Fre", "Lör", "Sön"].map(day => <div key={day} className="hidden py-1 text-center text-xs font-semibold sm:block" aria-hidden="true">{day}</div>)}
        {Array.from({ length: period.firstWeekday }, (_, index) => <span key={`empty-${index}`} className="hidden sm:block" aria-hidden="true" />)}
        {period.days.map(day => <Link key={day} href={`?manad=${period.month}&dag=${day}`} aria-label={`${day}, ${calendar.days[day] ?? 0} uppdrag`} aria-current={period.day === day ? "date" : undefined} className={`flex min-h-14 min-w-11 flex-col items-center justify-center rounded-lg border p-1 text-sm ${period.day === day ? "border-brand-700 bg-brand-100 font-semibold" : day === period.today ? "border-brand-400 bg-brand-50" : "border-stone-200 hover:bg-stone-50"}`}>
          <span className="text-xs capitalize text-stone-600 sm:hidden">{weekdayLabel.format(new Date(`${day}T12:00:00Z`))}</span>
          <span>{Number(day.slice(-2))}</span>
          <span className="text-xs text-stone-600">{calendar.days[day] ?? 0}<span className="sm:hidden"> uppdrag</span></span>
        </Link>)}
      </nav>
    </section>
    <section className="space-y-3" aria-labelledby="agenda"><div className="flex flex-wrap items-center justify-between gap-3"><h2 id="agenda" tabIndex={-1} className="scroll-mt-24 font-semibold">{period.day ? `Uppdrag ${period.day}` : `Uppdrag ${monthLabel}`} ({calendar.total})</h2>{period.day && <Link href={`?manad=${period.month}`} className="btn-secondary">Visa hela månaden</Link>}</div>
      {calendar.items.length ? <ul className="space-y-2">{calendar.items.map(order => <li key={order.id} className="card p-4"><Link href={`/entreprenor?order=${encodeURIComponent(order.id)}&${new URLSearchParams({ ...query, fran: "kalender", sida: String(page) })}`} className="flex min-h-11 flex-wrap items-center justify-between gap-3"><span><span className="block font-semibold text-brand-800">#{order.orderNumber} · {order.title}</span><span className="text-sm text-stone-600">{formatViewingDateTime(order.scheduledAt)}</span></span><WorkOrderStatusBadge status={order.status} /></Link></li>)}</ul> : <p className="card p-5 text-stone-600">Inga bokade uppdrag i det här urvalet på denna sida.</p>}
      <AdminPagination page={page} total={calendar.total} query={query} />
    </section>
  </div>;
}
