import Link from "next/link";
import { notFound } from "next/navigation";
import { ApplicationStatusBadge } from "@/components/StatusBadges";
import { getAdminPersonDetail } from "@/lib/repositories/admin-records";

export const metadata = { title: "Admin – Personkort" };

export default async function AdminPersonDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const detail = await getAdminPersonDetail(id);
  if (!detail) notFound();
  const { person, history } = detail;
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <Link href="/admin/hyresgaster" className="text-sm text-brand-700 underline">Hyresgäster och personer</Link>
        <h1 className="text-2xl font-bold text-stone-900">{person.firstName} {person.lastName}</h1>
        {person.protectedIdentity && <span className="badge bg-red-100 text-red-800">Skyddad identitet</span>}
        {person.email && <p className="break-words text-sm">{person.email}</p>}
        {person.phone && <p className="text-sm">{person.phone}</p>}
      </header>
      {history && (
        <section className="card space-y-3 p-5">
          <h2 className="font-semibold">Ansökningshistorik</h2>
          {history.applications.length === 0 ? <p>Inga ansökningar att visa.</p> : (
            <ul className="divide-y divide-stone-100">
              {history.applications.map((application) => (
                <li key={application.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                  <Link href={`/admin/ansokningar/${application.id}`} className="text-brand-700 underline">
                    {application.listing?.title ?? "Öppna ansökan"}
                  </Link>
                  <ApplicationStatusBadge status={application.status} />
                  {application.submittedAt && <span>{new Date(application.submittedAt).toLocaleDateString("sv-SE")}</span>}
                </li>
              ))}
            </ul>
          )}
          {history.total > history.applications.length && (
            <p className="text-sm text-stone-600">Visar de senaste {history.applications.length} av {history.total} ansökningar.</p>
          )}
        </section>
      )}
    </div>
  );
}
