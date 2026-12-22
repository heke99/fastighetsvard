import Link from "next/link";
import { notFound } from "next/navigation";
import { readTrial } from "@/lib/repositories/mail-trial";
import { MailTrialForm } from "./MailTrialForm";

export const metadata = { title: "Prova ett utskick" };

export default async function MailTrialPage({ searchParams }: { searchParams: Promise<{ person?: string | string[] }> }) {
  const { person } = await searchParams;
  if (person !== undefined && (typeof person !== "string" || !person || person.length > 128)) notFound();
  const audience = await readTrial(person ?? null);
  if (!audience) notFound();
  return <div className="max-w-4xl space-y-5">
    <Link href={person ? "/admin/hyresgaster/" + encodeURIComponent(person) : "/admin/meddelanden"} className="btn-secondary">Tillbaka</Link>
    <h1 className="text-2xl font-bold">Prova ett utskick</h1>
    <p className="rounded-lg bg-amber-50 p-4 text-amber-950">Endast testpersoner med adresser på example.invalid. Inga mejl skickas och inga meddelanden sparas i Mina sidor.</p>
    {audience.rows.length ? <MailTrialForm key={person ?? "group"} rows={audience.rows} person={person ?? null} />
      : <p>Det finns inga testkontakter eller aktuella testhyresgäster för detta prov.</p>}
  </div>;
}
