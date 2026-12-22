import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { listAssignedInspections } from "@/lib/repositories/move-out-inspections";
import { AdminPagination, parseAdminPage, parseAdminPageSize } from "@/components/admin/AdminPagination";
import { MoveOutInspections } from "@/components/admin/MoveOutInspections";
import { ReviewedDraftForm } from "@/components/admin/ReviewedDraftForm";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { utcTimestampForClient } from "@/lib/utc-timestamp";
import { changeInspectionAction } from "./actions";

export const metadata = { title: "Admin – Mina besiktningar" };

export default async function InspectionsPage({ searchParams }: {
  searchParams: Promise<{ sida?: string | string[]; sidstorlek?: string | string[] }>;
}) {
  const user = await requireStaff();
  if (!user.organizationId || !hasPermission(user.permissions, "inspections", "read")) redirect("/admin");
  const editable = hasPermission(user.permissions, "inspections", "update");
  const query = await searchParams;
  const pageSize = parseAdminPageSize(query.sidstorlek);
  const page = parseAdminPage(query.sida, pageSize);
  const { items, total } = await listAssignedInspections(page, pageSize);
  return <div className="space-y-5">
    <h1 className="text-2xl font-bold">Mina besiktningar</h1>
    <p>Här visas dina tilldelade besiktningar för pågående avflyttningar.</p>
    {!total && <p>Du har inga tilldelade besiktningar.</p>}
    {items.map(({ terminationId, version, inspection, address, city, unitNumber, protocolText }) => {
      const start = inspection.scheduledAt && utcTimestampForClient(inspection.scheduledAt);
      return <section key={`${terminationId}:${inspection.type}`} className="card min-w-0 space-y-3 break-words p-4">
        <h2 className="text-lg font-semibold">{address}, {city} · Objekt {unitNumber}</h2>
        <MoveOutInspections terminationId={terminationId} version={version} inspections={[inspection]}
          onlyType={inspection.type} editable={editable} />
        {protocolText && <p className="whitespace-pre-wrap">Protokoll · {protocolText}</p>}
        {editable && !inspection.completedAt && start && (Date.parse(start) <= Date.now()
          ? <ReviewedDraftForm revision={version} current={formatViewingDateTime(start)} action={changeInspectionAction} submitLabel="Slutför och spara protokoll">
            <input type="hidden" name="terminationId" value={terminationId} />
            <input type="hidden" name="type" value={inspection.type} />
            <input type="hidden" name="version" value={version} />
            <input type="hidden" name="intent" value="record" />
            <label className="label">Besiktningsprotokoll
              <textarea name="protocol" required maxLength={4000} rows={5} className="input" />
            </label>
            <p className="text-sm">Beskriv skick och eventuella åtgärder. Undvik personuppgifter.</p>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" name="confirmed" value="yes" required /> Besiktningen är genomförd. Jag har granskat protokollet som låses när jag sparar.
            </label>
          </ReviewedDraftForm>
          : <p>Du kan spara protokollet från den bokade tiden. Uppdatera sidan när det är dags.</p>)}
      </section>;
    })}
    <AdminPagination page={page} total={total} pageSize={pageSize} />
  </div>;
}
