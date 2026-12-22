import { utcTimestampForClient } from "@/lib/utc-timestamp";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { MaintenanceStatusBadge } from "@/components/StatusBadges";
import { getCurrentActiveTenancy } from "@/lib/repositories/public-catalog";
import { AdminPagination, parseAdminPage } from "@/components/admin/AdminPagination";
import { listMyMaintenanceHistoryPage } from "@/lib/repositories/portal-records";
import { maintenanceRequestLocationLabel } from "@/lib/maintenance-location-label";

function submittedDay(value: string) {
  const instant = utcTimestampForClient(value);
  return instant ? new Date(instant).toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" }) : "Datum saknas";
}

export const metadata = { title: "Mina felanmälningar" };

export default async function MyMaintenancePage({ searchParams }: { searchParams: Promise<{ sida?: string | string[] }> }) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.personId) redirect("/logga-in");

  const page = parseAdminPage((await searchParams).sida);
  const [{ items: requests, total }, tenancy] = await Promise.all([listMyMaintenanceHistoryPage(user.personId, page), getCurrentActiveTenancy()]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">Mina felanmälningar</h1>
          <p className="mt-1 text-stone-500">Se hur det går med dina felanmälningar och läs meddelanden och bilagor i varje ärende.</p>
        </div>
        {tenancy && <Link href="/mina-sidor/felanmalan/ny" className="btn-primary">Ny felanmälan</Link>}
      </header>

      {requests.length === 0 ? (
        <div className="card p-10 text-center">
          <p className="font-semibold text-stone-700">{total ? "Inga felanmälningar på denna sida." : "Du har inga felanmälningar."}</p>
          {tenancy && <Link href="/mina-sidor/felanmalan/ny" className="btn-primary mt-4">Gör en felanmälan</Link>}
        </div>
      ) : (
        <ul className="space-y-3">
          {requests.map((r) => (
            <li key={r.id}>
              <Link href={`/mina-sidor/felanmalan/${encodeURIComponent(r.id)}${page > 1 ? `?sida=${page}` : ""}`} className="card flex flex-col gap-2 p-4 transition hover:shadow-md sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-semibold text-stone-900">
                    #{r.requestNumber} · {r.title}
                    {r.isEmergency && <span className="badge ml-2 bg-red-100 text-red-800">Akut</span>}
                  </p>
                  <p className="text-sm text-stone-500">
                    {maintenanceRequestLocationLabel(r)} · {r.category} ·{" "}
                    {submittedDay(r.createdAt)}
                  </p>
                </div>
                <MaintenanceStatusBadge status={r.status} audience="tenant" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <AdminPagination page={page} total={total} />
    </div>
  );
}
