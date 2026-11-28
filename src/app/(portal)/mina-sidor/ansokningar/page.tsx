import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { ApplicationStatusBadge } from "@/components/StatusBadges";
import { AcceptCoApplicantInviteForm } from "./CoApplicantForms";
import { ApplicationOffer } from "./ApplicationOffer";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { listMyApplications } from "@/lib/repositories/portal-records";

const offerStatusLabels: Record<string, string> = {
  SENT: "Skickat",
  ACCEPTED: "Accepterat",
  DECLINED: "Avböjt",
  EXPIRED: "Utgånget",
  WITHDRAWN: "Återkallat",
  CANCELLED: "Återkallat",
};

export const metadata = { title: "Mina ansökningar" };

export default async function MyApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ skickad?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user?.personId) redirect("/logga-in");
  const { skickad } = await searchParams;

  const applications = await listMyApplications();
  const now = Date.now();
  const submittedApplication = typeof skickad === "string"
    ? applications.find(app => app.id === skickad && app.submittedAt
      && app.members.some(member => member.personId === user.personId && member.role === "MAIN_APPLICANT"))
    : undefined;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-stone-900">Mina ansökningar</h1>
        <p className="mt-1 text-stone-500">
          Följ status för dina bostadsansökningar och svara på erbjudanden.
        </p>
      </header>

      {submittedApplication && (
        <div role="status" className="card border-l-4 border-l-brand-600 bg-brand-50 p-4 text-sm font-medium text-brand-900">
          Din ansökan är inskickad. Vi återkommer så snart den har granskats.
          <a href={`#ansokan-${submittedApplication.id}`} className="ml-2 underline">Visa din ansökan</a>
        </div>
      )}

      <AcceptCoApplicantInviteForm />

      {applications.length === 0 ? (
        <div className="card p-10 text-center">
          <p className="font-semibold text-stone-700">Du har inga ansökningar ännu.</p>
          <Link href="/lediga-bostader" className="btn-primary mt-4">Sök bostad</Link>
        </div>
      ) : (
        <ul className="space-y-4">
          {applications.map((app) => {
            const activeOffer = app.offers.find(
              (o) => o.personId === user.personId && o.status === "SENT" && new Date(o.expiresAt).getTime() > now
            );
            const isMain = app.members.some((m) => m.personId === user.personId && m.role === "MAIN_APPLICANT");
            return (
              <li key={app.id} id={`ansokan-${app.id}`} className="card scroll-mt-24 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold text-stone-900">
                      <Link href={`/mina-sidor/ansokningar/${app.id}`} className="hover:underline">
                        {app.listing.title}
                      </Link>
                    </h2>
                    <p className="text-sm text-stone-500">
                      {app.listing.unit.address}, {app.listing.unit.city} · Ansökt{" "}
                      {app.submittedAt ? new Date(app.submittedAt).toLocaleDateString("sv-SE") : "–"}
                      {!isMain && " · Medsökande"}
                      {app.isInternalTransfer && " · Intern omflyttning"}
                    </p>
                  </div>
                  <ApplicationStatusBadge status={app.status} />
                </div>

                {app.offers.length > 0 && (
                  <details className="mt-3 text-sm text-stone-600">
                    <summary className="cursor-pointer font-medium">Erbjudandehistorik</summary>
                    <ul className="mt-2 space-y-1">
                      {app.offers.map((offer) => (
                        <li key={offer.id}>
                          {offer.status === "SENT" && new Date(offer.expiresAt).getTime() <= now
                            ? "Utgånget"
                            : (offerStatusLabels[offer.status] ?? offer.status)}
                          {" · Svarstid: "}{formatViewingDateTime(offer.expiresAt)}
                          {offer.respondedAt && ` · Svarat: ${new Date(offer.respondedAt).toLocaleDateString("sv-SE")}`}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}

                {activeOffer && isMain && (
                  <ApplicationOffer offer={activeOffer} isInternalTransfer={app.isInternalTransfer} />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
