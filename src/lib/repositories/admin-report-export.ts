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

export async function listAdminUnitReportRows(organizationId: string) {
  const admin = createAdminClient();
  const rows: UnitReportRow[] = [];
  let afterId: string | undefined;
  const seen = new Set<string>();
  while (true) {
    let query = admin
      .from("admin_unit_report_export")
      .select("id,unitNumber,type,address,city,status,rent,propertyName,contractNumber,firstName,lastName")
      .eq("organizationId", organizationId)
      .order("id")
      .limit(500);
    if (afterId) query = query.gt("id", afterId);

    const { data, error } = await query;
    if (error) throw new Error(`Objektrapporten kunde inte läsas (${error.code}).`);
    if (!Array.isArray(data)) throw new Error("Objektrapporten saknar en verifierbar sida.");
    if (!data.length) break;
    for (const row of data) {
      if (typeof row.id !== "string" || !row.id || seen.has(row.id)) throw new Error("Objektrapporten innehåller en upprepad eller ogiltig rad.");
      seen.add(row.id);
    }
    rows.push(...data);
    afterId = data[data.length - 1].id;
  }

  return rows.sort((left, right) =>
    left.unitNumber.localeCompare(right.unitNumber, "sv-SE") || left.id.localeCompare(right.id)
  );
}
