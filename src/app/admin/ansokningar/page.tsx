import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { propertyScopeForPermission, propertyScopeIncludes } from "@/lib/permissions";
import { ActionForm } from "@/components/admin/ActionForm";
import { ADMIN_PAGE_SIZE, AdminPagination, parseAdminPage } from "@/components/admin/AdminPagination";
import { ApplicationStatusBadge, applicationStatusOptions } from "@/components/StatusBadges";
import { changeApplicationStatusAction, sendOfferAction } from "../actions";
import { applicationTransitions } from "@/lib/state-machines";
import { formatSek } from "@/components/ListingCard";
import { listAdminApplications } from "@/lib/repositories/admin-records";

export const metadata = { title: "Admin – Ansökningar" };

export default async function AdminApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string | string[]; sida?: string | string[]; annons?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user?.organizationId) redirect("/admin");
  const readScope = propertyScopeForPermission(user, "applications", "read");
  if (readScope?.length === 0) redirect("/admin");

  const { status: filter, sida, annons } = await searchParams;
  const status = applicationStatusOptions.find((option) => option.value === filter)?.value;
  const listingId = typeof annons === "string" && annons.trim() ? annons : undefined;
  const page = parseAdminPage(sida);
  const { applications, total } = await listAdminApplications(user.organizationId, {
    listingId,
    status,
    offset: (page - 1) * ADMIN_PAGE_SIZE,
    limit: ADMIN_PAGE_SIZE,
    propertyIds: readScope,
  });

  const updateScope = propertyScopeForPermission(user, "applications", "update");
  const now = Date.now();
  const offerScope = propertyScopeForPermission(user, "offers", "create");

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-stone-900">Ansökningar</h1>

      <form method="GET" className="flex flex-wrap items-end gap-2">
        {listingId && <input type="hidden" name="annons" value={listingId} />}
        <div>
          <label htmlFor="status" className="label">Ansökningsstatus</label>
          <select id="status" name="status" defaultValue={status ?? ""} className="input">
            <option value="">Alla statusar</option>
            {applicationStatusOptions.map(({ value, label }) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn-secondary">Visa</button>
        {listingId && <a href="/admin/ansokningar" className="btn-secondary">Visa alla annonser</a>}
      </form>
      {listingId && (
        <p className="text-sm text-stone-600">
          Visar ansökningar för {applications[0]?.listing?.title ?? "vald annons"}.
        </p>
      )}

      {applications.length === 0 ? (
        <div className="card p-10 text-center text-stone-500">Inga ansökningar i det här urvalet.</div>
      ) : (
        <ul className="space-y-4">
          {applications.map((app) => {
            const propertyId = app.listing?.unit?.propertyId;
            const canUpdate = propertyScopeIncludes(updateScope, propertyId);
            const canOffer = propertyScopeIncludes(offerScope, propertyId);
            const main = app.members.find((m) => m.role === "MAIN_APPLICANT");
            const nextStatuses = (applicationTransitions[app.status] ?? []).filter(
              (s) => ![
                "SUBMITTED", "OFFER_SENT", "ACCEPTED", "DECLINED",
                "CONTRACT_SENT", "CONTRACT_SIGNED", "WITHDRAWN", "VIEWING_BOOKED",
              ].includes(s)
            );
            const sentOffer = app.offers.find((offer) => offer.status === "SENT");
            const canRenewOffer = sentOffer && (!sentOffer.offeredStartDate || new Date(sentOffer.expiresAt).getTime() <= now);
            const canSendOffer = canOffer && (
              (app.status === "OFFER_SENT" && canRenewOffer) ||
              (["QUALIFIED", "UNDER_REVIEW", "VIEWING_BOOKED", "VIEWING_OFFERED"].includes(app.status) && !sentOffer)
            );
            return (
              <li key={app.id} className="card p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold text-stone-900">
                      <Link href={`/admin/ansokningar/${app.id}`} className="text-brand-700 underline">
                        {app.listing?.title ?? "Öppna ansökan"}
                      </Link>{" "}
                      <span className="font-normal text-stone-500">
                        {app.listing?.unit && `(${app.listing.unit.unitNumber} · ${app.listing.unit.address})`}
                      </span>
                    </h2>
                    <p className="mt-0.5 text-sm text-stone-600">
                      Huvudsökande:{" "}
                      <strong>{main?.person ? `${main.person.firstName} ${main.person.lastName}` : "–"}</strong>
                      {main?.person?.email && ` · ${main.person.email}`}
                    </p>
                    <p className="text-sm text-stone-500">
                      Inkomst: {app.monthlyIncome ? `${formatSek(app.monthlyIncome)} kr/mån` : "–"} ·{" "}
                      Sysselsättning: {app.employment ?? "–"} ·{" "}
                      Ansökt: {app.submittedAt ? new Date(app.submittedAt).toLocaleDateString("sv-SE") : "–"}
                      {app.isInternalTransfer && (
                        <span className="badge ml-2 bg-brand-700 text-white">Intern omflyttning</span>
                      )}
                    </p>
                    {app.message && <p className="mt-1 text-sm italic text-stone-500">&quot;{app.message}&quot;</p>}
                  </div>
                  <ApplicationStatusBadge status={app.status} />
                </div>

                {((canUpdate && nextStatuses.length > 0) || canSendOffer) && (
                  <div className="mt-3 flex flex-wrap gap-1.5 border-t border-stone-100 pt-3">
                    {canUpdate && nextStatuses.map((next) => (
                      <form key={next} action={changeApplicationStatusAction} className={next === "NEEDS_SUPPLEMENT" ? "w-full space-y-2" : undefined}>
                        <input type="hidden" name="applicationId" value={app.id} />
                        <input type="hidden" name="expectedStatus" value={app.status} />
                        <input type="hidden" name="toStatus" value={next} />
                        {next === "NEEDS_SUPPLEMENT" && (
                          <label className="block max-w-lg text-sm">
                            Vilka uppgifter behöver den sökande komplettera?
                            <textarea name="supplementRequest" required maxLength={4000} rows={3} className="input mt-1" />
                          </label>
                        )}
                        <button type="submit" className="rounded border border-stone-300 px-2 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100">
                          {next === "NEEDS_SUPPLEMENT" ? "Begär komplettering" : applicationStatusOptions.find((option) => option.value === next)?.label ?? next}
                        </button>
                      </form>
                    ))}
                    {canSendOffer && (
                      <ActionForm action={sendOfferAction} submitLabel={canRenewOffer ? "Skicka nytt erbjudande" : "Skicka erbjudande"}
                                  submitClassName="rounded bg-brand-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-brand-800">
                        <input type="hidden" name="applicationId" value={app.id} />
                      </ActionForm>
                      )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <AdminPagination page={page} total={total} query={{
        ...(status ? { status } : {}),
        ...(listingId ? { annons: listingId } : {}),
      }} />
    </div>
  );
}
