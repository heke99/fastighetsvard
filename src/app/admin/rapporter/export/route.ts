import { reportSelection } from "@/lib/report-selection";
import { RENTAL_OCCUPANCY_DEFINITION } from "@/lib/rental-occupancy";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { listAdminInvoiceReportPeriods, listAdminUnitReportRows } from "@/lib/repositories/admin-report-export";
import { getReportWorkspace } from "@/lib/repositories/report-workspace";
import { buildReportMeasures, isSnapshotMetric, parseReportFilters, reportStatusLabel, REPORT_METRICS, REPORT_UNIT_TYPES } from "@/lib/report-workspace";
import { reportCsv } from "@/lib/report-csv";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  const user = await getCurrentUser();
  if (!user?.organizationId || !hasPermission(user.permissions, "reports", "read") || !hasPermission(user.permissions, "reports", "export")) return Response.json({ error: "Behörighet saknas." }, { status: 403, headers });
  const query = new URL(request.url).searchParams;
  if (new Set(query.keys()).size !== query.size) return Response.json({ error: "Välj ett värde per filter." }, { status: 400, headers });
  const { filters, errors } = parseReportFilters(Object.fromEntries(query));
  if (errors.length) return Response.json({ error: errors.join(" ") }, { status: 400, headers });
  try {
    const snapshot = await getReportWorkspace(filters, true);
    if (query.has("urval") && query.get("urval") !== reportSelection(filters, snapshot)) {
      return Response.json({ error: "Rapporten har ändrats. Uppdatera rapporten och granska urvalet före export." }, { status: 409, headers });
    }
    let records: (string | number | null | undefined)[][];
    if (filters.metric === "units") {
      // Retain the existing authorized unit export and protected-identity mask.
      // Its row selection and current statuses come from the same report.
      const byId = new Map((await listAdminUnitReportRows(user.organizationId, snapshot.rows.map(row => row.id))).map(row => [row.id, row]));
      records = [["Objektsnummer", "Typ", "Adress", "Ort", "Aktuell status", "Hyra SEK", "Hyresgäst", "Avtalsnummer", "Fastighet"], ...snapshot.rows.map(row => {
        const unit = byId.get(row.id);
        return [row.unit_number, REPORT_UNIT_TYPES[row.unit_type as keyof typeof REPORT_UNIT_TYPES], unit?.address, unit?.city, reportStatusLabel("units", row.status), row.amount, [unit?.firstName, unit?.lastName].filter(Boolean).join(" "), unit?.contractNumber, row.property_name];
      })];
    } else if (filters.metric === "invoices") {
      const invoicePeriods = await listAdminInvoiceReportPeriods(user.organizationId, snapshot.rows.map(row => row.id));
      records = [["Mått", "Referens", "Status", "Fakturadatum", "Fastighet", "Objekt", "Objektstyp", "Belopp", "Inbetalt netto", "Valuta", "Kredit", "Förfallet saldo", "Fakturaperiod från", "Fakturaperiod till", "Saldo avläst vid"], ...snapshot.rows.map(row => {
        const period = invoicePeriods.get(row.id);
        return [REPORT_METRICS[row.kind], row.number, reportStatusLabel(row.kind, row.status), row.day, row.property_name, row.unit_number, row.unit_type ? REPORT_UNIT_TYPES[row.unit_type as keyof typeof REPORT_UNIT_TYPES] : "", row.amount, row.paid, row.currency, row.credit ? "Ja" : "Nej", row.overdue_balance, period?.periodStart?.slice(0, 10), period?.periodEnd?.slice(0, 10), snapshot.asOf];
      })];
    } else if (filters.metric) {
      records = [["Mått", "Referens", "Status", "Rapportdatum", "Fastighet", "Objekt", "Objektstyp", "Belopp", "Inbetalt netto", "Valuta", "Kredit", "Förfallet saldo", "Definition"], ...snapshot.rows.map(row => [REPORT_METRICS[row.kind], row.number, reportStatusLabel(row.kind, row.status), row.day, row.property_name, row.unit_number, row.unit_type ? REPORT_UNIT_TYPES[row.unit_type as keyof typeof REPORT_UNIT_TYPES] : "", row.amount, row.paid, row.currency, row.credit ? "Ja" : "Nej", row.overdue_balance, row.kind === "occupancy" ? RENTAL_OCCUPANCY_DEFINITION : ""])];
    } else {
      records = [["Rapportdel", "Mått", "Aktuellt värde", "Enhet", "Period från", "Period till", "Föregående värde", "Föregående från", "Föregående till", "Referensdag", "Fastighet", "Objektstyp", "Definition", "Saldo avläst vid"], ...buildReportMeasures(snapshot).map(measure => [measure.section, measure.label, measure.current, measure.format === "money" ? measure.currency : measure.format === "percent" ? "%" : "antal", isSnapshotMetric(measure.metric) ? "Aktuellt bestånd" : snapshot.from, isSnapshotMetric(measure.metric) ? "" : snapshot.to, filters.compare ? measure.previous : null, filters.compare && measure.previous !== null ? snapshot.previousFrom : "", filters.compare && measure.previous !== null ? snapshot.previousTo : "", isSnapshotMetric(measure.metric) ? snapshot.occupancyReferenceDay : "", snapshot.property?.name ?? "Alla fastigheter", filters.unitType ? REPORT_UNIT_TYPES[filters.unitType as keyof typeof REPORT_UNIT_TYPES] : "Alla objektstyper", measure.metric === "occupancy" ? RENTAL_OCCUPANCY_DEFINITION : "", measure.metric === "invoices" && measure.status === "overdue" && measure.format === "money" ? snapshot.asOf : ""])];
    }
    const previous = filters.metric && filters.period === "previous";
    const from = previous ? snapshot.previousFrom : filters.from;
    const to = previous ? snapshot.previousTo : filters.to;
    await audit({ organizationId: user.organizationId, userId: user.id, action: "report_export", entityType: "report", after: { rows: records.length - 1, metric: filters.metric ?? "summary", from, to, propertyId: filters.propertyId || null, unitType: filters.unitType || null, period: filters.period } });
    return new Response(reportCsv(records), { headers: { ...headers, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="rapport-${filters.metric ?? "oversikt"}-${from}-${to}.csv"` } });
  } catch { return Response.json({ error: "Exporten kunde inte skapas. Försök igen." }, { status: 503, headers }); }
}
