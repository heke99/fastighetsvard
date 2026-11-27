import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { listAdminUnitReportRows } from "@/lib/repositories/admin-report-export";
import { reportCsv } from "@/lib/report-csv";

/** CSV-export av objekt- och uthyrningsrapport. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user?.organizationId || !hasPermission(user.permissions, "reports", "export")) {
    return NextResponse.json(
      { error: { code: "forbidden", message: "Behörighet saknas." } },
      { status: 403 }
    );
  }

  const units = await listAdminUnitReportRows(user.organizationId);

  const header = ["objektsnummer", "typ", "adress", "ort", "status", "hyra", "hyresgast", "avtalsnummer", "fastighet"];
  const records = units.map((unit) => [
    unit.unitNumber,
    unit.type,
    unit.address,
    unit.city,
    unit.status,
    unit.rent,
    [unit.firstName, unit.lastName].filter(Boolean).join(" "),
    unit.contractNumber,
    unit.propertyName,
  ]);

  await audit({
    organizationId: user.organizationId,
    userId: user.id,
    action: "report_export",
    entityType: "report",
    after: { rows: units.length },
  });

  return new NextResponse(reportCsv([header, ...records]), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Cache-Control": "private, no-store",
      "Content-Disposition": `attachment; filename="objektsrapport-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
