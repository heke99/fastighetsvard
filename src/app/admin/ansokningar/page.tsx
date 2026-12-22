import { stockholmDay } from "@/lib/stockholm-time";
import { QueryForm } from "@/components/QueryForm";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { propertyScopeForPermission } from "@/lib/permissions";
import { AdminPagination, parseAdminPage, parseAdminPageSize } from "@/components/admin/AdminPagination";
import { ApplicationStatusBadge, applicationStatusOptions } from "@/components/StatusBadges";
import { formatSek } from "@/components/ListingCard";
import { listAdminApplications, canFilterAdminPerson } from "@/lib/repositories/admin-records";
import { ApplicationComparison } from "@/components/admin/ApplicationComparison";
import { employmentLabel } from "@/lib/application-progress";

export const metadata = { title: "Admin – Ansökningar" };

export default async function AdminApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ sidstorlek?: string | string[]; status?: string | string[]; sida?: string | string[]; annons?: string | string[]; person?: string | string[] }>;
}) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId) redirect("/admin");
  const readScope = propertyScopeForPermission(user, "applications", "read");
  if (readScope?.length === 0) redirect("/admin");

  const { status: filter, sida, annons, person } = await searchParams;
  const personId = typeof person === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(person) ? person : undefined;
  if (person && (!personId || !await canFilterAdminPerson(user.organizationId, personId))) notFound();
  const status = filter === "active" ? "active" : applicationStatusOptions.find((option) => option.value === filter)?.value;
  const listingId = typeof annons === "string" && annons.trim() ? annons : undefined;
  const pageSize = parseAdminPageSize((await searchParams).sidstorlek);
  const page = parseAdminPage(sida, pageSize);
  const { applications, total } = await listAdminApplications(user.organizationId, {
    listingId,
    personId,
    status,
    offset: (page - 1) * pageSize,
    limit: pageSize,
    propertyIds: readScope,
  });

  const backParams = new URLSearchParams({ ...(status ? { status } : {}), ...(listingId ? { annons: listingId } : {}), ...(personId ? { person: personId } : {}), sida: String(page), sidstorlek: String(pageSize) });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-stone-900">Ansökningar</h1>

      <QueryForm className="flex flex-wrap items-end gap-2"><input type="hidden" name="sidstorlek" value={pageSize} />
        {listingId && <input type="hidden" name="annons" value={listingId} />}
        {personId && <input type="hidden" name="person" value={personId} />}
        <div>
          <label htmlFor="status" className="label">Ansökningsstatus</label>
          <select id="status" name="status" defaultValue={status ?? ""} className="input">
            <option value="">Alla statusar</option>
            <option value="active">Aktiva ansökningar</option>
            {applicationStatusOptions.map(({ value, label }) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn-secondary">Visa</button>
        {listingId && <a href="/admin/ansokningar" className="btn-secondary">Visa alla annonser</a>}
      </QueryForm>
      {personId && <p className="text-sm text-stone-600">Här visas ansökningarna för den person du har valt. <Link href={`/admin/hyresgaster/${encodeURIComponent(personId)}`} className="text-brand-700 underline">Till personkortet</Link> · <Link href="/admin/ansokningar" className="text-brand-700 underline">Visa alla personer</Link></p>}
      {listingId && (
        <p className="text-sm text-stone-600">
          Visar ansökningar för {applications[0]?.listing?.title ?? "vald annons"}.
        </p>
      )}

      <ApplicationComparison key={backParams.toString()} applications={applications.map(application => {
        const person = application.members.find(member => member.role === "MAIN_APPLICANT")?.person;
        return { id: application.id, name: person ? `${person.firstName} ${person.lastName}` : "Personuppgift saknas", listing: application.listing?.title ?? "Annons", href: `/admin/ansokningar/${application.id}?${backParams}`, status: application.status, monthlyIncome: application.monthlyIncome == null ? null : Number(application.monthlyIncome), employment: application.employment ?? null, submittedDate: application.submittedAt ? stockholmDay(application.submittedAt) : "Inte inskickad" };
      })} />

      {applications.length === 0 ? (
        <div className="card p-10 text-center text-stone-500">Inga ansökningar matchar dina val.</div>
      ) : (
        <ul className="space-y-4">
          {applications.map((app) => {
            const main = app.members.find((m) => m.role === "MAIN_APPLICANT");
            return (
              <li key={app.id} className="card p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold text-stone-900">
                      <Link href={`/admin/ansokningar/${app.id}?${backParams}`} className="inline-flex min-h-11 min-w-11 items-center text-brand-700 underline">
                        {app.listing?.title ?? "Öppna ansökan"}
                      </Link>{" "}
                      <span className="font-normal text-stone-500">
                        {app.listing?.unit && `(${app.listing.unit.unitNumber} · ${app.listing.unit.address})`}
                      </span>
                    </h2>
                    <p className="mt-0.5 text-sm text-stone-600">
                      <span className="block break-all">Ansökningsreferens: {app.id}</span>
                      Huvudsökande:{" "}
                      <strong>{main?.person ? `${main.person.firstName} ${main.person.lastName}` : "–"}</strong>
                      {main?.person?.email && ` · ${main.person.email}`}
                    </p>
                    <p className="text-sm text-stone-500">
                      Inkomst: {app.monthlyIncome ? `${formatSek(app.monthlyIncome)} kr/mån` : "–"} ·{" "}
                      Sysselsättning: {employmentLabel(app.employment)} ·{" "}
                      Ansökt: {app.submittedAt ? stockholmDay(app.submittedAt) : "–"}
                      {app.isInternalTransfer && (
                        <span className="badge ml-2 bg-brand-700 text-white">Intern omflyttning</span>
                      )}
                    </p>
                    {app.message && <p className="mt-1 text-sm italic text-stone-500">&quot;{app.message}&quot;</p>}
                  </div>
                  <ApplicationStatusBadge status={app.status} />
                </div>

                <div className="mt-3 flex flex-wrap gap-2"><Link href={`/admin/ansokningar/${app.id}?${backParams}`} className="btn-primary">Hantera ansökan</Link>{app.offers.some(offer => offer.status === "SENT") && <span className="self-center text-sm text-stone-600">Erbjudande skickat</span>}</div>
              </li>
            );
          })}
        </ul>
      )}
      <AdminPagination page={page} pageSize={pageSize} total={total} query={{
        ...(status ? { status } : {}),
        ...(listingId ? { annons: listingId } : {}),
        ...(personId ? { person: personId } : {}),
      }} />
    </div>
  );
}
