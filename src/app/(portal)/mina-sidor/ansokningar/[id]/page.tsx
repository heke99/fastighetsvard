import { formatAnswer } from "@/lib/application-answers";
import { stockholmDay } from "@/lib/stockholm-time";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApplicationStatusBadge } from "@/components/StatusBadges";
import { getCurrentUser } from "@/lib/auth";
import type { ApplicationStatus } from "@/lib/database-types";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ApplicationOffer } from "../ApplicationOffer";
import { CreateCoApplicantInviteForm } from "../CoApplicantForms";
import { ApplicationSupplementForm } from "./ApplicationSupplementForm";
import { randomUUID } from "node:crypto";
import { WithdrawApplicationForm, type WithdrawalViewing } from "./WithdrawApplicationForm";

export const metadata = { title: "Ansökningsdetaljer" };

const answerFields = [
  ["desiredMoveInDate", "Önskat inflyttningsdatum"],
  ["currentHousing", "Nuvarande boendeform"],
  ["employment", "Sysselsättning"],
  ["employmentType", "Anställningsform"],
  ["currentLandlord", "Nuvarande hyresvärd"],
  ["employer", "Arbetsgivare"],
  ["monthlyIncome", "Månadsinkomst före skatt (kr)"],
  ["otherIncome", "Övriga inkomster"],
  ["references", "Referenser"],
  ["pets", "Husdjur"],
  ["vehicles", "Fordon"],
  ["specialNeeds", "Särskilda behov"],
  ["message", "Meddelande till uthyraren"],
] as const;

type ApplicationDetail = {
  id: string;
  title: string;
  status: ApplicationStatus;
  address: string;
  city: string;
  submittedAt: string | null;
  canWithdraw: boolean;
  withdrawalViewings?: WithdrawalViewing[] | null;
  isMainApplicant: boolean;
  supplementRequest: string | null;
  supplementRequestId: string | null;
  supplementHistory?: Array<{ id: string; question: string | null; answer: string; answeredAt: string; requestedAt: string | null }>;
  withdrawalReason?: string | null;
  coApplicantCount?:number;
  answers: Partial<Record<(typeof answerFields)[number][0], string | number | null>> | null;
};

export default async function ApplicationDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<{status?: string; sida?: string}> }) {
  const query = await searchParams;
  const back = new URLSearchParams();
  if (typeof query?.status === "string" && ["alla","aktiva","erbjudande","avslutade"].includes(query.status)) back.set("status", query.status);
  if (typeof query?.sida === "string" && /^[1-9]\d{0,7}$/.test(query.sida)) back.set("sida", query.sida);
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.personId) redirect("/logga-in");

  const { id } = await params;
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("current_person_application_detail", { p_application_id: id });
  if (error) throw new Error("Kunde inte läsa ansökan.");
  if (!data) notFound();

  const detail = data as ApplicationDetail;
  let offer: React.ComponentProps<typeof ApplicationOffer>["offer"] | null = null;
  let isInternalTransfer = false;
  if (detail.isMainApplicant && detail.status === "OFFER_SENT") {
    const now = new Date().toISOString();
    const [offerResult, applicationResult] = await Promise.all([
      client.from("Offer")
        .select("id,status,expiresAt,offeredStartDate,offeredRent,offeredDeposit,offeredNoticePeriodMonths")
        .eq("applicationId", id).eq("personId", user.personId).eq("status", "SENT")
        .gt("expiresAt", now).order("expiresAt", { ascending: true }).order("id").limit(1).maybeSingle(),
      client.from("Application").select("isInternalTransfer").eq("id", id).maybeSingle(),
    ]);
    if (offerResult.error || applicationResult.error) throw new Error("Kunde inte läsa erbjudandet.");
    offer = offerResult.data as React.ComponentProps<typeof ApplicationOffer>["offer"] | null;
    isInternalTransfer = applicationResult.data?.isInternalTransfer === true;
  }
  const answers = answerFields.flatMap(([key, label]) => {
    const raw = detail.isMainApplicant ? detail.answers?.[key] : null;
    const value = typeof raw !== "string" ? raw
      : key === "desiredMoveInDate" ? raw.slice(0, 10)
      : ["currentHousing", "employment", "employmentType"].includes(key) ? formatAnswer(raw) : raw;
    return typeof value === "number" || (typeof value === "string" && value.trim())
      ? [{ key, label, value }]
      : [];
  });

  return (
    <div className="space-y-6">
      <header>
        <Link href={back.size ? `/mina-sidor/ansokningar?${back}` : "/mina-sidor/ansokningar"} className="inline-flex min-h-11 items-center text-sm text-brand-700 underline">Mina ansökningar</Link>
        <h1 className="mt-2 text-2xl font-bold text-stone-900">{detail.title}</h1>
        <p className="mt-1 text-stone-500">{detail.address}, {detail.city}</p>
        <div className="mt-2"><ApplicationStatusBadge status={detail.status} /></div>
        {detail.submittedAt && <p className="mt-2 text-sm text-stone-500">Inskickad {stockholmDay(detail.submittedAt)}</p>}
      </header>

      <section className="card space-y-2 p-5"><h2 className="font-semibold">Deltagare i ansökan</h2>
        <p className="text-sm text-stone-700">Din roll: {detail.isMainApplicant ? "Huvudsökande" : "Medsökande"}.</p>
        {typeof detail.coApplicantCount === "number" && Number.isSafeInteger(detail.coApplicantCount) && detail.coApplicantCount >= 0
          ? <p className="text-sm text-stone-700">{detail.coApplicantCount === 0 ? "Inga accepterade medsökande ännu." : `${detail.coApplicantCount} accepterade medsökande.`}</p>
          : <p className="text-sm text-stone-600">Vi kunde inte kontrollera hur många medsökande som finns just nu.</p>}
        {!detail.isMainApplicant && <p className="text-sm text-stone-600">Huvudsökanden hanterar erbjudanden och nya inbjudningar.</p>}
      </section>
      {answers.length > 0 && (
        <section className="card p-5" aria-labelledby="submitted-answers">
          <h2 id="submitted-answers" className="font-semibold">Inskickade uppgifter</h2>
          <dl className="mt-3 space-y-3 text-sm">
            {answers.map(({ key, label, value }) => (
              <div key={key}>
                <dt className="font-medium text-stone-700">{label}</dt>
                <dd className="whitespace-pre-wrap break-words">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {detail.supplementHistory?.length ? <section className="card space-y-3 p-5">
        <h2 className="font-semibold">Tidigare kompletteringar</h2>
        {detail.supplementHistory.map(entry => <div key={entry.id} className="whitespace-pre-wrap break-words">
          {entry.question && entry.requestedAt && <p>Fråga {stockholmDay(entry.requestedAt)} · {entry.question}</p>}
          <p>Besvarad {stockholmDay(entry.answeredAt)} · {entry.answer}</p>
        </div>)}
      </section> : null}
      {detail.status === "NEEDS_SUPPLEMENT" && detail.supplementRequestId && detail.supplementRequest && (
        <section className="card space-y-3 p-5">
          <h2 className="font-semibold">Begäran om komplettering</h2>
          <p className="whitespace-pre-wrap break-words text-sm">{detail.supplementRequest}</p>
          <ApplicationSupplementForm key={detail.id} applicationId={detail.id} requestId={detail.supplementRequestId} />
        </section>
      )}

      {detail.isMainApplicant && ["SUBMITTED", "RECEIVED", "UNDER_REVIEW", "NEEDS_SUPPLEMENT"].includes(detail.status) && (
        <CreateCoApplicantInviteForm applicationId={detail.id} />
      )}
      {detail.withdrawalReason && (
        <section className="card space-y-2 p-5">
          <h2 className="font-semibold">Erbjudandet har återkallats</h2>
          <p className="text-sm text-stone-700">{detail.withdrawalReason}</p>
        </section>
      )}
      {detail.isMainApplicant && detail.status === "OFFER_SENT" && !offer &&
        <p role="status">Det finns inget öppet erbjudande att besvara. Svarstiden kan ha gått ut.</p>}
      {offer && <ApplicationOffer offer={offer} isInternalTransfer={isInternalTransfer} />}
      {detail.canWithdraw && <WithdrawApplicationForm key={JSON.stringify([detail.id,detail.withdrawalViewings])}
        applicationId={detail.id} viewings={detail.withdrawalViewings ?? []} initialOperationId={randomUUID()} />}
      {detail.status === "WITHDRAWN" && <p role="status">Ansökan är återkallad. Du hittar eventuella kvarvarande bokningar och köplatser under <Link className="text-brand-700 underline" href="/mina-sidor/visningar">Mina visningar</Link>.</p>}
    </div>
  );
}
