import Link from "next/link";
import { notFound } from "next/navigation";
import { trialAudienceKey } from "@/lib/services/mail-trial";
import { readTrial } from "@/lib/repositories/mail-trial";
import { TrialQueue } from "./TrialQueue";
import { controlTrial } from "./actions";
import { MailTrialForm } from "./MailTrialForm";

export const metadata = { title: "Prova ett utskick" };

export default async function MailTrialPage({ searchParams }: { searchParams: Promise<{ person?: string | string[]; jobb?: string }> }) {
  const { person, jobb } = await searchParams;
  if (person !== undefined && (typeof person !== "string" || !person || person.length > 128)) notFound();
  if (jobb) {
    const summary = await controlTrial({ person: person ?? null, batch: jobb, command: "status" });
    if (!summary) notFound();
    return <TrialQueue key={summary.id} initial={summary} person={person ?? null} />;
  }
  const audience = await readTrial(person ?? null);
  if (!audience) notFound();
  const audienceKey = trialAudienceKey(audience.rows);
  return <div className="max-w-4xl space-y-5">
    <Link href={person ? "/admin/hyresgaster/" + encodeURIComponent(person) : "/admin/meddelanden"} className="btn-secondary">Tillbaka</Link>
    <h1 className="text-2xl font-bold">Prova ett utskick</h1>
    <p className="rounded-lg bg-amber-50 p-4 text-amber-950">Endast testpersoner med adresser på example.invalid. Inga mejl skickas och inga meddelanden sparas i Mina sidor.</p>
    {audience.rows.length ? <MailTrialForm queueEnabled={process.env.FADDEBO_MAIL_TRIAL_QUEUE === "true"} key={[person, audienceKey].join(":")} audienceKey={audienceKey} rows={audience.rows} person={person ?? null} />
      : <p>Det finns inga testkontakter eller aktuella testhyresgäster för detta prov.</p>}
  </div>;
}
