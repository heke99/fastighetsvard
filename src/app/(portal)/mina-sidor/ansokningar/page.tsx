import { ongoingApplicationStatuses, finishedApplicationStatuses } from "@/lib/application-groups";
import { stockholmDay } from "@/lib/stockholm-time";
import { QueryForm } from "@/components/QueryForm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { ApplicationStatusBadge } from "@/components/StatusBadges";
import { AcceptCoApplicantInviteForm } from "./CoApplicantForms";
import { ApplicationOffer } from "./ApplicationOffer";
import { isOpenOffer, offerEventLabel } from "@/lib/offer-availability";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { listMyApplicationPage } from "@/lib/repositories/portal-records";
import { AdminPagination, parseAdminPage } from "@/components/admin/AdminPagination";
import { utcTimestampForClient } from "@/lib/utc-timestamp";

const statusFilters: Record<string, { label: string; statuses?: string[] }> = {
  alla: { label: "Alla ansökningar" },
  aktiva: { label: "Pågående", statuses: ongoingApplicationStatuses },
  erbjudande: { label: "Erbjudanden", statuses: ["OFFER_SENT"] },
  avslutade: { label: "Avslutade", statuses: finishedApplicationStatuses },
};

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
  searchParams: Promise<{ skickad?: string; sida?: string | string[]; status?: string }>;
}) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.personId) redirect("/logga-in");
  const { skickad, sida, status } = await searchParams;
  const page = parseAdminPage(sida);
  const selected = status && Object.hasOwn(statusFilters, status) ? status : "alla";
  const { items: applications, total } = await listMyApplicationPage(page, statusFilters[selected].statuses);
  const now = Date.now();
  const submittedApplication = typeof skickad === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(skickad)
    ? applications.find(app => app.id === skickad && app.status !== "DRAFT" && typeof app.submittedAt === "string" && Number.isFinite(Date.parse(app.submittedAt))
      && Array.isArray(app.members) && app.members.some(member => member.personId === user.personId && member.role === "MAIN_APPLICANT"))
    : undefined;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-stone-900">Mina ansökningar</h1>
        <p className="mt-1 text-stone-500">
          Se hur det går med dina bostadsansökningar och svara på erbjudanden.
        </p>
      </header>

      {submittedApplication && (
        <div role="status" className="card border-l-4 border-l-brand-600 bg-brand-50 p-4 text-sm font-medium text-brand-900">
          Din ansökan är inskickad. Vi återkommer så snart den har granskats.
          <Link href={`/mina-sidor/ansokningar/${encodeURIComponent(submittedApplication.id)}`} className="ml-2 inline-flex min-h-11 min-w-11 items-center underline">Visa din ansökan och bjud in medsökande</Link>
        </div>
      )}

      <AcceptCoApplicantInviteForm />
      <QueryForm key={selected} autoComplete="off" className="flex flex-wrap items-end gap-3">
        <div><label htmlFor="application-status" className="label">Visa ansökningar</label><select id="application-status" name="status" defaultValue={selected} className="input">{Object.entries(statusFilters).map(([value, filter]) => <option key={value} value={value}>{filter.label}</option>)}</select></div>
        <button className="btn-secondary" type="submit">Visa</button>
      </QueryForm>

      {applications.length === 0 ? (
        <div className="card p-10 text-center">
          <p className="font-semibold text-stone-700">{selected === "alla" && page === 1 ? "Du har inga ansökningar ännu." : "Det finns inga ansökningar som matchar ditt val på den här sidan."}</p>
          <Link href="/lediga-bostader" className="btn-primary mt-4">Sök bostad</Link>
          {(page > 1 || selected !== "alla") && <Link href="/mina-sidor/ansokningar" className="btn-secondary mt-4">Visa alla ansökningar</Link>}
        </div>
      ) : (
        <ul className="space-y-4">
          {applications.map((app) => {
            const activeOffer = app.offers.find(
              (o: Record<string, any>) => o.personId === user.personId && isOpenOffer(o as {status:string;expiresAt:string},now)
            );
            const isMain = app.members.some((m) => m.personId === user.personId && m.role === "MAIN_APPLICANT");
            return (
              <li key={app.id} id={`ansokan-${app.id}`} className="card scroll-mt-24 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold text-stone-900">
                      {page === 1 && selected === "alla" ? (
                        <Link href={`/mina-sidor/ansokningar/${app.id}`} className="inline-flex min-h-11 min-w-11 max-w-full items-center hover:underline">{app.listing.title}</Link>
                      ) : (
                        <Link href={`/mina-sidor/ansokningar/${app.id}?${new URLSearchParams({status: selected, sida: String(page)})}`} className="inline-flex min-h-11 min-w-11 max-w-full items-center hover:underline">{app.listing.title}</Link>
                      )}
                    </h2>
                    <p className="text-sm text-stone-500">
                      {app.listing.unit.address}, {app.listing.unit.city} · Ansökt{" "}
                      {app.submittedAt ? stockholmDay(app.submittedAt) : "–"}
                      {!isMain && " · Medsökande"}
                      {app.isInternalTransfer && " · Intern omflyttning"}
                    </p>
                  </div>
                  <ApplicationStatusBadge status={app.status} />
                </div>

                {app.offers.length > 0 && (
                  <details className="mt-3 text-sm text-stone-600">
                    <summary className="min-h-11 cursor-pointer py-3 font-medium">Erbjudandehistorik</summary>
                    <ul className="mt-2 space-y-1">
                      {app.offers.map((offer) => (
                        <li key={offer.id}>
                          {offer.status === "SENT" && new Date(utcTimestampForClient(offer.expiresAt) ?? "").getTime() <= now
                            ? "Utgånget"
                            : (offerStatusLabels[offer.status] ?? offer.status)}
                          {" · Svarstid: "}{formatViewingDateTime(offer.expiresAt)}
                          {offer.respondedAt && offerEventLabel(offer.status) && ` · ${offerEventLabel(offer.status)}: ${stockholmDay(offer.respondedAt)}`}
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
      <AdminPagination page={page} total={total} query={{ status: selected }} />
    </div>
  );
}
