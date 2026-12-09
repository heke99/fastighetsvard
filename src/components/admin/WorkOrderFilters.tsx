import { QueryForm } from "@/components/QueryForm";
import { QuerySelect } from "@/components/QuerySelect";
import Link from "next/link";
import { WORK_ORDER_LABELS, WORK_ORDER_PRIORITIES, workOrderFilterQuery, type WorkOrderFilters as Filters } from "@/lib/work-order-workspace";

export function WorkOrderFilters({ filters, suppliers, contractor = false, pageSize }: {
  filters: Filters;
  suppliers?: { id: string; name: string; isActive?: boolean }[];
  contractor?: boolean;
  pageSize?: number;
}) {
  return <QueryForm key={new URLSearchParams(workOrderFilterQuery(filters)).toString()} autoComplete="off" className="card grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Filtrera arbetsorder">
    {pageSize !== undefined && <input type="hidden" name="sidstorlek" value={pageSize}/>}
    <div className="sm:col-span-2"><label htmlFor="work-search" className="label">Sök rubrik eller ordernummer</label><input id="work-search" name="q" type="search" defaultValue={filters.query} maxLength={120} className="input" placeholder="Till exempel läckage eller #120" /></div>
    <div><label htmlFor="work-status" className="label">Status</label><QuerySelect id="work-status" name="status" initialValue={filters.status} className="input"><option value="active">Aktiva uppdrag</option><option value="all">Alla statusar</option><option value="new">Nya uppdrag</option><option value="completed">Avslutade uppdrag</option>{!contractor && <option value="invoiced_missing_reference">Fakturerade utan fakturaunderlag</option>}{Object.entries(WORK_ORDER_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</QuerySelect></div>
    <div><label htmlFor="work-priority" className="label">Prioritet</label><select id="work-priority" name="prio" defaultValue={filters.priority} className="input"><option value="">Alla prioriteringar</option>{Object.entries(WORK_ORDER_PRIORITIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
    {!contractor && <div><label htmlFor="work-supplier" className="label">Tilldelning</label><select id="work-supplier" name="entreprenor" defaultValue={filters.supplierId} className="input"><option value="">Alla entreprenörer</option><option value="internal">Internt / ingen entreprenör</option>{suppliers?.map(supplier => <option key={supplier.id} value={supplier.id}>{supplier.name}{supplier.isActive === false ? " (inaktiv)" : ""}</option>)}</select></div>}
    <div><label htmlFor="work-time" className="label">Bokning</label><select id="work-time" name="tid" defaultValue={filters.schedule} className="input"><option value="all">Alla tider</option><option value="overdue">Bokad tid har passerat</option><option value="upcoming">Kommande bokningar</option><option value="unscheduled">Tid saknas</option></select></div>
    <div><label htmlFor="work-sort" className="label">Sortering</label><select id="work-sort" name="sort" defaultValue={filters.sort} className="input"><option value="priority">Högsta prioritet först</option><option value="oldest">Äldsta först</option><option value="scheduled">Bokningstid först</option></select></div>
    <div className="flex flex-wrap items-end gap-2"><button type="submit" className="btn-primary">Visa arbetsorder</button><Link href={contractor ? "/entreprenor" : "/admin/arbetsorder"} className="btn-secondary">Rensa</Link></div>
  </QueryForm>;
}
