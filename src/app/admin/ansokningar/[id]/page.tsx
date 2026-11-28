import Link from "next/link";
import { notFound } from "next/navigation";
import { ApplicationStatusBadge } from "@/components/StatusBadges";
import type { ApplicationStatus } from "@/lib/database-types";
import { getCurrentUser } from "@/lib/auth";
import { propertyScopeForPermission } from "@/lib/permissions";
import { getAdminApplicationDetail } from "@/lib/repositories/admin-records";

export const metadata = { title: "Admin – Ansökningsdetaljer" };

const answerLabels: Readonly<Record<string, string>> = {
  hyresratt: "Hyresrätt",
  bostadsratt: "Bostadsrätt",
  villa: "Villa/radhus",
  inneboende: "Inneboende",
  hos_foraldrar: "Hos föräldrar",
  anstalld: "Anställd",
  egen_foretagare: "Egen företagare",
  student: "Student",
  pensionar: "Pensionär",
  arbetssokande: "Arbetssökande",
  tillsvidare: "Tillsvidare",
  visstid: "Visstid",
  provanstallning: "Provanställning",
  timanstallning: "Timanställning",
  annat: "Annat",
};

function formatAnswer(value: string | null) {
  return value && Object.hasOwn(answerLabels, value) ? answerLabels[value] : value;
}

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString("sv-SE", { timeZone: "UTC" }) : null;
}

export default async function AdminApplicationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [detail, user] = await Promise.all([getAdminApplicationDetail(id), getCurrentUser()]);
  if (!detail) notFound();

  const { application, title, person, members, supplements } = detail;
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
        <Link href="/admin/ansokningar" className="text-sm text-brand-700 underline">Alla ansökningar</Link>
        <h1 className="text-2xl font-bold text-stone-900">{title}</h1>
        <ApplicationStatusBadge status={application.status as ApplicationStatus} />
        {application.submittedAt && (
          <p className="text-sm text-stone-600">Inskickad {formatDate(application.submittedAt)}</p>
        )}
      </header>

      <section className="card space-y-2 p-5">
        <h2 className="font-semibold">Huvudsökande</h2>
        {person ? (
          <address className="not-italic text-sm text-stone-700">
            <p>{person.firstName} {person.lastName}</p>
            {person.email && <p className="break-words">{person.email}</p>}
            {person.phone && <p>{person.phone}</p>}
            {canOpenPerson && !person.protectedIdentity && application.mainApplicantPersonId && (
              <Link href={`/admin/hyresgaster/${application.mainApplicantPersonId}`} className="text-brand-700 underline">Öppna personkort</Link>
            )}
          </address>
        ) : <p className="text-sm text-stone-600">Uppgift saknas.</p>}
      </section>

      {members.some(member=>member.role==="CO_APPLICANT") && <section className="card p-5 space-y-2"><h2 className="font-semibold">Accepterade medsökande</h2><ul className="space-y-1">{members.filter(member=>member.role==="CO_APPLICANT").map(member=><li key={member.id}>{member.person?`${member.person.firstName} ${member.person.lastName}`:"Personuppgift saknas"}</li>)}</ul></section>}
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
