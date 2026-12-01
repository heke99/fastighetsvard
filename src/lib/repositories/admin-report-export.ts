import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

interface UnitReportRow {
  id: string;
  unitNumber: string;
  type: string;
  address: string;
  city: string;
  status: string;
  rent: number | string | null;
  propertyName: string | null;
  contractNumber: string | null;
  firstName: string | null;
  lastName: string | null;
}

const EXPORT_ID_BATCH = 100;

export async function listAdminUnitReportRows(organizationId: string, unitIds: string[]) {
  const admin = createAdminClient();
  const ids = [...new Set(unitIds)];
  const rows: UnitReportRow[] = [];
  for (let offset = 0; offset < ids.length; offset += EXPORT_ID_BATCH) {
    const batch = ids.slice(offset, offset + EXPORT_ID_BATCH);
    const expected = new Set(batch);
    const { data, error } = await admin.from("admin_unit_report_export")
      .select("id,unitNumber,type,address,city,status,rent,propertyName,contractNumber,firstName,lastName")
      .eq("organizationId", organizationId).in("id", batch);
    if (error) throw new Error(`Objektrapporten kunde inte läsas (${error.code}).`);
    if (!Array.isArray(data)) throw new Error("Objektrapporten saknar verifierbara rader.");
    for (const row of data) {
      if (!expected.delete(row.id)) throw new Error("Objektrapporten innehåller en upprepad eller oväntad rad.");
    }
    if (expected.size) throw new Error("Objektrapportens urval har ändrats. Försök igen.");
    rows.push(...data);
  }
  return rows.sort((left, right) =>
    left.unitNumber.localeCompare(right.unitNumber, "sv-SE") || left.id.localeCompare(right.id)
  );
}

export async function listAdminInvoiceReportPeriods(organizationId: string, invoiceIds: string[]) {
  const admin = createAdminClient();
  const ids = [...new Set(invoiceIds)];
  const periods = new Map<string, { periodStart: string | null; periodEnd: string | null }>();
  for (let offset = 0; offset < ids.length; offset += EXPORT_ID_BATCH) {
    const batch = ids.slice(offset, offset + EXPORT_ID_BATCH);
    const expected = new Set(batch);
    const { data, error } = await admin.from("Invoice").select("id,periodStart,periodEnd")
      .eq("organizationId", organizationId).in("id", batch);
    if (error) throw new Error(`Fakturaperioderna kunde inte läsas (${error.code}).`);
    if (!Array.isArray(data)) throw new Error("Fakturarapporten saknar verifierbara rader.");
    for (const row of data) {
      if (!expected.delete(row.id)) throw new Error("Fakturarapporten innehåller en upprepad eller oväntad rad.");
      periods.set(row.id, row);
    }
    if (expected.size) throw new Error("Fakturarapportens urval har ändrats. Försök igen.");
  }
  return periods;
}
