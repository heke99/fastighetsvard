import { stockholmDay } from "@/lib/stockholm-time";
import { formatAnswer } from "@/lib/application-answers";
import { SupplementRequestFields } from "@/components/admin/SupplementRequestFields";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ApplicationStatusBadge, applicationStatusOptions } from "@/components/StatusBadges";
import type { ApplicationStatus } from "@/lib/database-types";
import { getCurrentUser } from "@/lib/auth";
import { propertyScopeForPermission, propertyScopeIncludes } from "@/lib/permissions";
import { applicationTransitions } from "@/lib/state-machines";
import { ActionForm } from "@/components/admin/ActionForm";
import { changeApplicationStatusFormAction, sendApplicationOfferFormAction } from "../actions";
import { getAdminApplicationDetail } from "@/lib/repositories/admin-records";
import { ApplicationProgress } from "@/components/admin/ApplicationProgress";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { reviewRentalOffer } from "@/lib/repositories/rental-operations";
import { isOpenOffer } from "@/lib/offer-availability";
import { hasPermission } from "@/lib/permissions";

export const metadata = { title: "Admin – Ansökningsdetaljer" };

function formatDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString("sv-SE", { timeZone: "UTC" }) : null;
}

export default async function AdminApplicationDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ annons?: string; visning?: string; period?: string; deltagarsida?: string; status?: string; sida?: string; sidstorlek?: string; person?: string }> }) {
  const { id } = await params;
  const [detail, user] = await Promise.all([getAdminApplicationDetail(id), getCurrentUser({ onUnavailable: "throw" })]);
  if (!detail) notFound();

  const { application, title, person, members, supplements, offers } = detail;
  const listQuery = await searchParams;
  const backParams = new URLSearchParams();
  for (const key of ["annons","status","sida","sidstorlek","person"] as const) if (typeof listQuery[key] === "string") backParams.set(key, listQuery[key].slice(0, key === "person" ? 128 : 120));
  const fromViewing = typeof listQuery.visning === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(listQuery.visning);
  if (fromViewing) {
    for (const key of ["visning", "period", "deltagarsida"] as const) {
      if (typeof listQuery[key] === "string") backParams.set(key, listQuery[key].slice(0, 128));
    }
  }
  const backHref = fromViewing ? `/admin/visningar?${backParams}` : `/admin/ansokningar?${backParams}`;
  const relation = (value: unknown) => Array.isArray(value) ? value[0] : value;
  const scopedListing = relation(application.scopeListing) as { scopeUnit?: unknown } | undefined;
  const scopedUnit = relation(scopedListing?.scopeUnit) as { propertyId?: string } | undefined;
  const propertyId = scopedUnit?.propertyId;
  const canUpdate = !!user && propertyScopeIncludes(propertyScopeForPermission(user, "applications", "update"), propertyId);
  const canOffer = !!user && propertyScopeIncludes(propertyScopeForPermission(user, "offers", "create"), propertyId);
  const status = application.status as ApplicationStatus;
  const nextStatuses = (applicationTransitions[status] ?? []).filter(next => !["SUBMITTED","OFFER_SENT","ACCEPTED","DECLINED","CONTRACT_SENT","CONTRACT_SIGNED","WITHDRAWN","VIEWING_BOOKED"].includes(next));
  const sentOffer = offers.find(offer => offer.status === "SENT");
  const canRenewOffer = !!sentOffer && (!sentOffer.offeredStartDate || !isOpenOffer(sentOffer));
  const canSendOffer = canOffer && ((status === "OFFER_SENT" && canRenewOffer) || (["QUALIFIED","UNDER_REVIEW","VIEWING_BOOKED","VIEWING_OFFERED"].includes(status) && !sentOffer));
  const review = canSendOffer ? await reviewRentalOffer(application.id).catch(() => null) : null;
  const canConfirmOffer = review && review.deposit !== undefined && review.noticePeriodMonths !== undefined && Number.isFinite(review.rent) && Number(review.rent) > 0;
  const acceptedCoApplicants = members.filter((member) => member.role === "CO_APPLICANT");
  const canOpenPerson = user && propertyScopeForPermission(user, "persons", "read") === null;
  const fields = [
    ["Önskad inflyttning", formatDate(application.desiredMoveInDate)],
    ["Intern omflyttning", application.isInternalTransfer ? "Ja" : "Nej"],
    ["Nuvarande boendeform", formatAnswer(application.currentHousing)],
    ["Nuvarande hyresvärd", application.currentLandlord],
    ["Sysselsättning", formatAnswer(application.employment)],
    ["Arbetsgivare", application.employer],
    ["Anställningsform", formatAnswer(application.employmentType)],
    ["Månadsinkomst före skatt", application.monthlyIncome != null
      ? `${Number(application.monthlyIncome).toLocaleString("sv-SE")} kr`
      : null],
    ["Övriga inkomster", application.otherIncome],
    ["Referenser", application.references],
    ["Husdjur", application.pets],
    ["Fordon", application.vehicles],
    ["Särskilda behov", application.specialNeeds],
    ["Meddelande till uthyraren", application.message],
  ] as const;

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <Link href={backHref} className="btn-secondary">{fromViewing ? "Till visningens deltagare" : "Till ansökningar"}</Link>
        <h1 className="text-2xl font-bold text-stone-900">{title}</h1>
        <p className="break-all text-sm text-stone-600">Ansökningsreferens: {application.id}</p>
        <ApplicationStatusBadge status={application.status as ApplicationStatus} />
        {application.submittedAt && (
          <p className="text-sm text-stone-600">Inskickad {stockholmDay(application.submittedAt)}</p>
        )}
      </header>

      <ApplicationProgress status={status} />
      {user && hasPermission(user.permissions, "viewings", "read") && <Link href={`/admin/visningar?annons=${encodeURIComponent(application.listingId)}`} className="btn-secondary">Visningar och deltagare för annonsen</Link>}

      <section className="card space-y-3 p-5">
        <h2 className="font-semibold">Hantera ansökan</h2>
        {sentOffer && <p className="text-sm text-stone-600">Erbjudandet gäller till {formatViewingDateTime(sentOffer.expiresAt)}{canRenewOffer ? " · kan behöva förnyas" : ""}.</p>}
        {((canUpdate && nextStatuses.length > 0) || canSendOffer) ? <div className="flex flex-wrap gap-3">
          {canUpdate && nextStatuses.map(next => <ActionForm key={`${status}-${next}`} action={changeApplicationStatusFormAction} submitLabel={next === "NEEDS_SUPPLEMENT" ? "Begär komplettering" : applicationStatusOptions.find(option => option.value === next)?.label ?? next} submitClassName="btn-secondary" className={next === "NEEDS_SUPPLEMENT" ? "w-full space-y-2" : "space-y-2"}>
            <input type="hidden" name="applicationId" value={application.id} /><input type="hidden" name="expectedStatus" value={status} /><input type="hidden" name="toStatus" value={next} />
            {next === "NEEDS_SUPPLEMENT" && <SupplementRequestFields />}
            {["NOT_QUALIFIED", "CLOSED"].includes(next) && <label className="flex min-h-11 max-w-xs items-start gap-2 text-sm"><input type="checkbox" name="confirm" value="yes" required className="mt-1 h-5 w-5 shrink-0" /><span>Jag har granskat ansökan och bekräftar ändringen till {applicationStatusOptions.find(option => option.value === next)?.label.toLocaleLowerCase("sv-SE")}.</span></label>}
          </ActionForm>)}
          {canSendOffer && !canConfirmOffer && (
            <p className="text-sm text-amber-900">Hyra och tillträde kunde inte bekräftas. Kontrollera annonsen och ladda om ansökan.</p>
          )}
          {canConfirmOffer && <ActionForm key={JSON.stringify(review)} action={sendApplicationOfferFormAction} submitLabel={canRenewOffer ? "Skicka nytt erbjudande" : "Skicka erbjudande"} submitClassName="btn-primary">
            <input type="hidden" name="applicationId" value={application.id} />
            <input type="hidden" name="applicationVersion" value={review.applicationVersion} />
            <input type="hidden" name="reviewedRent" value={String(review.rent)} />
            <input type="hidden" name="reviewedStartsAt" value={review.startsAt} />
            <input type="hidden" name="reviewedDeposit" value={review.deposit ?? ""} />
            <input type="hidden" name="reviewedNotice" value={review.noticePeriodMonths ?? ""} />
            <p className="text-sm text-stone-700">Deposition {review.deposit === null ? "ej angiven" : review.deposit.toLocaleString("sv-SE") + " kr"}. Uppsägningstid {review.noticePeriodMonths === null ? "ej angiven" : review.noticePeriodMonths + " mån"}.</p>
            <p className="text-sm text-stone-700">Hyra {Number(review.rent).toLocaleString("sv-SE")} kr/mån. Tillträde {formatDate(review.startsAt)}.</p>
            <label className="flex max-w-sm items-start gap-2 text-sm"><input type="checkbox" name="confirm" value="yes" required className="mt-1 h-5 w-5 shrink-0" /><span>Jag har granskat hyran, tillträdet, depositionen och uppsägningstiden och vill skicka erbjudandet till sökanden.</span></label>
          </ActionForm>}
        </div> : <p className="text-sm text-stone-600">Det finns inga åtgärder du kan utföra i ansökans nuvarande läge med dina behörigheter.</p>}
      </section>
      <section className="card space-y-2 p-5">
        <h2 className="font-semibold">Huvudsökande</h2>
        {person ? (
          <address className="not-italic text-sm text-stone-700">
            <p>{person.firstName} {person.lastName}</p>
            {person.email && <p className="break-words"><a href={`mailto:${person.email}`} className="inline-flex min-h-11 min-w-11 max-w-full items-center break-all text-brand-700 underline">{person.email}</a></p>}
            {person.phone && <p><a href={`tel:${person.phone}`} className="inline-flex min-h-11 min-w-11 items-center text-brand-700 underline">{person.phone}</a></p>}
            {canOpenPerson && !person.protectedIdentity && application.mainApplicantPersonId && (
              <Link href={`/admin/hyresgaster/${encodeURIComponent(application.mainApplicantPersonId)}`} className="inline-flex min-h-11 min-w-11 items-center text-brand-700 underline">Öppna personkort</Link>
            )}
          </address>
        ) : <p className="text-sm text-stone-600">Uppgift saknas.</p>}
      </section>

      {acceptedCoApplicants.length > 0 && (
        <section className="card space-y-2 p-5">
          <h2 className="font-semibold">Accepterade medsökande ({acceptedCoApplicants.length})</h2>
          <ul className="space-y-1">
            {acceptedCoApplicants.map((member) => (
              <li key={member.id}>
                {member.person ? `${member.person.firstName} ${member.person.lastName}` : "Personuppgift saknas"}
              </li>
            ))}
          </ul>
        </section>
      )}
      {supplements.length > 0 && (
        <section className="card space-y-3 p-5">
          <h2 className="font-semibold">Kompletteringar</h2>
          <ul className="space-y-3 text-sm">
            {supplements.map((event) => (
              <li key={event.id}>
                <p className="font-medium">{event.toStatus === "NEEDS_SUPPLEMENT" ? "Begäran" : "Svar"} · {formatDate(event.createdAt)}</p>
                <p className="whitespace-pre-wrap break-words">{event.comment}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card space-y-3 p-5">
        <h2 className="font-semibold">Inskickade uppgifter</h2>
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          {fields.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="font-medium text-stone-700">{label}</dt>
              <dd className="whitespace-pre-wrap break-words">{value || "–"}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
